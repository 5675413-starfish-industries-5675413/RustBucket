import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  symlink,
  access,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assessProject,
  auditAssessment,
  analyze,
  digest,
  seal,
  type AssessmentConfig,
} from "../../scripts/migration/assessment.js";
import {
  createHandoff,
  auditHandoff,
  decisionTemplate,
  verifyProject,
  auditChecks,
  migrationStatus,
  auditStatus,
} from "../../scripts/migration/handoff.js";
import { run } from "../../scripts/migration/runner.js";
import { runHttp } from "../../scripts/migration/http-runner.js";
import type { Config } from "../../scripts/migration/config.js";
import type { HttpConfig } from "../../scripts/migration/http-config.js";

const source =
  'const fs=require("node:fs"); exports.value=()=>"OK"; if(require.main===module)process.stdout.write(exports.value()+"\\n");';
const target = (file: string) => ({
  command: ["{node}", "{project}/" + file],
  sources: [file],
});
function config(): AssessmentConfig {
  return {
    schema: "rustbucket/assessment-config-v1",
    project: ".",
    entries: ["original.cjs"],
    sources: ["original.cjs"],
    manifests: ["package.json"],
    locks: ["package-lock.json"],
    timeoutMs: 1000,
    maxBytes: 16384,
    checks: (["original", "replacement"] as const).flatMap((stage) => {
      const file = stage === "original" ? "original.cjs" : "candidate.cjs";
      return [
        {
          id: stage + "-build",
          kind: "build" as const,
          stage,
          command: ["{node}", "--check", "{project}/" + file],
          sources: [file],
        },
        {
          id: stage + "-test",
          kind: "test" as const,
          stage,
          command: ["{node}", "{project}/checks.cjs", file],
          sources: [file, "checks.cjs"],
        },
      ];
    }),
  };
}
function contract(): Config {
  return {
    schema: "rustbucket/migration-cli-v1",
    project: ".",
    original: {
      ...target("original.cjs"),
      sources: [
        "original.cjs",
        "checks.cjs",
        "package.json",
        "package-lock.json",
      ],
    },
    candidate: {
      ...target("candidate.cjs"),
      sources: ["candidate.cjs", "checks.cjs"],
    },
    obligations: ["output"],
    timeoutMs: 1000,
    maxBytes: 16384,
    scenarios: [
      {
        id: "output",
        covers: ["output"],
        files: {},
        steps: [
          {
            args: [],
            stdin: "",
            expect: { code: 0, stdout: "OK\n", stderr: "", files: {} },
          },
        ],
      },
    ],
  };
}
async function fixture(
  fn: (dir: string, c: AssessmentConfig, v: Config) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "migration-assess-"));
  try {
    await writeFile(join(dir, "original.cjs"), source);
    await writeFile(join(dir, "candidate.cjs"), source);
    await writeFile(
      join(dir, "checks.cjs"),
      'require("node:assert/strict").equal(require("./"+process.argv[2]).value(),"OK");',
    );
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "fixture",
        type: "commonjs",
        dependencies: { example: "1.0.0" },
      }),
    );
    await writeFile(join(dir, "package-lock.json"), '{"lockfileVersion":3}');
    await fn(dir, config(), contract());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
async function setup(dir: string, c: AssessmentConfig, v: Config | HttpConfig) {
  await writeFile(join(dir, "assessment.json"), JSON.stringify(c));
  await writeFile(join(dir, "migration.json"), JSON.stringify(v));
  const a = await assessProject(
    join(dir, "assessment.json"),
    join(dir, "assessment"),
  );
  const d = decisionTemplate(a);
  d.boundary = v.schema === "rustbucket/migration-cli-v1" ? "command" : "http";
  d.verification = "migration.json";
  d.rationale = "Fixture boundary with exact independent expectations";
  for (const f of d.findings) {
    f.action = "acknowledge";
    f.reason =
      "Reviewed fixture behavior, preserved source and independent expectations";
  }
  await writeFile(join(dir, "decisions.json"), JSON.stringify(d));
  await createHandoff(
    join(dir, "assessment"),
    join(dir, "decisions.json"),
    join(dir, "handoff"),
  );
  return a;
}
async function complete(dir: string) {
  assert.equal(
    (
      await verifyProject(
        join(dir, "handoff"),
        "original",
        join(dir, "original-checks"),
      )
    ).status,
    "passed",
  );
  assert.equal(
    (await run("record", join(dir, "migration.json"), join(dir, "baseline")))
      .status,
    "passed",
  );
  assert.equal(
    (
      await verifyProject(
        join(dir, "handoff"),
        "replacement",
        join(dir, "replacement-checks"),
      )
    ).status,
    "passed",
  );
  assert.equal(
    (
      await run(
        "check",
        join(dir, "migration.json"),
        join(dir, "candidate"),
        join(dir, "baseline"),
      )
    ).status,
    "passed",
  );
}
const status = (dir: string, output?: string) =>
  migrationStatus(
    join(dir, "handoff"),
    join(dir, "original-checks"),
    join(dir, "replacement-checks"),
    join(dir, "baseline"),
    join(dir, "candidate"),
    output,
  );

test("A01 parser qualifies TS/JS syntax, locations, dependencies and unsupported boundaries without execution", async () =>
  fixture(async (dir, c) => {
    const code = `// import fake from "fake-comment";
const fake = 'require("fake-string")';
import type { Thing } from './helper.js';
export { value } from './helper.js';
import dep = require('example');
type Loaded = import('example').Thing;
import('example/subpath'); import(name);
const plugin = require('./missing');
new Worker(new URL('./worker.js', import.meta.url));
fetch('https://invalid.example');
const ui = <section />;
throw new Error('must never execute');`;
    await writeFile(join(dir, "entry.tsx"), code);
    await writeFile(
      join(dir, "helper.ts"),
      "export type Thing=number; export const value=1;",
    );
    await writeFile(join(dir, "worker.ts"), "export {};");
    c.entries = ["entry.tsx"];
    c.sources = ["entry.tsx", "helper.ts", "worker.ts"];
    const r = await analyze(c, dir);
    assert.equal(
      r.imports.filter(
        (i) => i.specifier === "./helper.js" && i.target === "helper.ts",
      ).length,
      2,
    );
    assert.equal(r.imports.find((i) => i.typeOnly)!.line, 3);
    assert.ok(
      r.imports.some(
        (i) => i.syntax === "import-equals" && i.resolution === "external",
      ),
    );
    assert.ok(r.imports.some((i) => i.resolution === "dynamic"));
    assert.ok(r.imports.some((i) => i.syntax === "import-type" && i.typeOnly));
    assert.ok(
      r.imports.some(
        (i) => i.specifier === "./missing" && i.resolution === "unresolved",
      ),
    );
    assert.ok(!r.imports.some((i) => i.specifier?.startsWith("fake")));
    assert.ok(r.findings.some((f) => f.kind === "ui"));
    assert.ok(r.findings.some((f) => f.kind === "runtime-boundary"));
    assert.ok(r.findings.some((f) => f.kind === "asset-url"));
    assert.equal(r.packages[0]!.declarations.dependencies!.example, "1.0.0");
  }));
test("A02 command handoff resumes from pending to independently checked original/replacement", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    const initial = await migrationStatus(
      join(dir, "handoff"),
      "-",
      "-",
      "-",
      "-",
      join(dir, "pending"),
    );
    assert.equal(initial.status, "pending");
    await auditStatus(join(dir, "pending"));
    await complete(dir);
    const r = await status(dir, join(dir, "status"));
    assert.equal(r.status, "checked");
    assert.ok(r.tasks.every((t) => t.status === "passed"));
    await auditStatus(join(dir, "status"));
  }));
test("A03 every finding needs exactly one explicit decision", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    const p = join(dir, "decisions.json"),
      d = JSON.parse(await readFile(p, "utf8"));
    d.findings.pop();
    await writeFile(p, JSON.stringify(d));
    await assert.rejects(
      createHandoff(join(dir, "assessment"), p, join(dir, "bad")),
      /Every finding/,
    );
  }));
test("A04 blocking decisions prevent command execution", async () =>
  fixture(async (dir, c, v) => {
    c.checks[0]!.command = [
      "{node}",
      "-e",
      "require('fs').writeFileSync('marker','ran')",
    ];
    await setup(dir, c, v);
    const p = join(dir, "decisions.json"),
      d = JSON.parse(await readFile(p, "utf8"));
    d.findings[0].action = "block";
    await writeFile(p, JSON.stringify(d));
    await createHandoff(join(dir, "assessment"), p, join(dir, "blocked"));
    const r = await verifyProject(
      join(dir, "blocked"),
      "original",
      join(dir, "checks"),
    );
    assert.equal(r.status, "failed");
    assert.equal(r.results.length, 0);
    await assert.rejects(access(join(dir, "marker")));
  }));
for (const fault of [
  "source",
  "manifest",
  "lock",
  "findings",
  "engine",
  "scope",
])
  test(`A05 ${fault} drift cannot pass resealed assessment`, async () =>
    fixture(async (dir, c, v) => {
      await setup(dir, c, v);
      if (fault === "source")
        await writeFile(join(dir, "original.cjs"), source + "// changed");
      else if (fault === "manifest")
        await writeFile(join(dir, "package.json"), '{"name":"other"}');
      else if (fault === "lock")
        await writeFile(
          join(dir, "package-lock.json"),
          '{"lockfileVersion":2}',
        );
      else {
        const p = join(dir, "assessment/report.json"),
          e = JSON.parse(await readFile(p, "utf8"));
        if (fault === "findings") e.report.findings = [];
        else if (fault === "scope")
          e.report.engine.scope.hashes["analyze.js"] = "changed";
        else e.report.engine.version = "wrong";
        e.sha256 = digest(e.report);
        await writeFile(p, JSON.stringify(e));
      }
      await assert.rejects(auditAssessment(join(dir, "assessment")), /drift/);
    }));
test("A06 malformed source fails assessment instead of skipping syntax", async () =>
  fixture(async (dir, c) => {
    await writeFile(join(dir, "original.cjs"), "const = ;");
    await assert.rejects(analyze(c, dir), /Cannot assess/);
  }));
test("A07 escaped source symlinks are rejected", async () =>
  fixture(async (dir, c) => {
    const outside = await mkdtemp(join(tmpdir(), "outside-assess-"));
    try {
      await writeFile(join(outside, "entry.cjs"), source);
      await rm(join(dir, "original.cjs"));
      await symlink(join(outside, "entry.cjs"), join(dir, "original.cjs"));
      await assert.rejects(analyze(c, dir), /escapes/);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  }));
for (const fault of ["exit", "timeout", "overflow"])
  test(`A08 ${fault} in build command is retained and blocks completion`, async () =>
    fixture(async (dir, c, v) => {
      c.timeoutMs = 100;
      c.maxBytes = 256;
      c.checks[0]!.command = [
        "{node}",
        "-e",
        fault === "exit"
          ? "process.exit(7)"
          : fault === "timeout"
            ? "setInterval(()=>{},1000)"
            : "process.stdout.write('x'.repeat(10000))",
      ];
      await setup(dir, c, v);
      const r = await verifyProject(
        join(dir, "handoff"),
        "original",
        join(dir, "original-checks"),
      );
      assert.equal(r.status, "failed");
      assert.equal(r.results.length, 1);
      if (fault === "exit") assert.equal(r.results[0]!.execution.code, 7);
      else assert.ok(r.results[0]!.execution.error);
      assert.equal(
        (
          await migrationStatus(
            join(dir, "handoff"),
            join(dir, "original-checks"),
            "-",
            "-",
            "-",
          )
        ).status,
        "blocked",
      );
    }));
for (const fault of ["missing", "order", "target", "exit"])
  test(`A09 ${fault} evidence cannot promote resealed build checks`, async () =>
    fixture(async (dir, c, v) => {
      await setup(dir, c, v);
      await verifyProject(
        join(dir, "handoff"),
        "original",
        join(dir, "checks"),
      );
      const p = join(dir, "checks/report.json"),
        e = JSON.parse(await readFile(p, "utf8"));
      if (fault === "missing") e.report.results.pop();
      else if (fault === "order") e.report.results.reverse();
      else if (fault === "target")
        e.report.target.executableSha256 = "0".repeat(64);
      else e.report.results[0].execution.code = 7;
      e.sha256 = digest(e.report);
      await writeFile(p, JSON.stringify(e));
      await assert.rejects(
        auditChecks(
          join(dir, "checks"),
          await auditHandoff(join(dir, "handoff")),
          "original",
        ),
      );
    }));
test("A10 changing original tests invalidates the handoff", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    await writeFile(join(dir, "checks.cjs"), "process.exit(0)");
    await assert.rejects(auditHandoff(join(dir, "handoff")), /drift/);
  }));
test("A11 source mutation by a successful command still fails verification", async () =>
  fixture(async (dir, c, v) => {
    c.checks[0]!.command = [
      "{node}",
      "-e",
      "require('fs').appendFileSync('original.cjs','// mutation')",
    ];
    await setup(dir, c, v);
    const r = await verifyProject(
      join(dir, "handoff"),
      "original",
      join(dir, "checks"),
    );
    assert.equal(r.status, "failed");
    assert.match(r.problems.join(), /changed/);
  }));
test("A12 changed replacement invalidates completed task evidence", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    await complete(dir);
    await status(dir, join(dir, "status"));
    await writeFile(join(dir, "candidate.cjs"), source + "// edited");
    assert.equal((await status(dir)).status, "blocked");
    await assert.rejects(auditStatus(join(dir, "status")), /changed/);
  }));
test("A13 replacement evidence must reference the selected original baseline", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    await complete(dir);
    v.candidate.command.push("unused");
    await writeFile(join(dir, "migration.json"), JSON.stringify(v));
    await run(
      "record",
      join(dir, "migration.json"),
      join(dir, "other-baseline"),
    );
    v.candidate.command.pop();
    await writeFile(join(dir, "migration.json"), JSON.stringify(v));
    const r = await migrationStatus(
      join(dir, "handoff"),
      join(dir, "original-checks"),
      join(dir, "replacement-checks"),
      join(dir, "other-baseline"),
      join(dir, "candidate"),
    );
    assert.equal(r.status, "blocked");
    assert.match(r.problems.join(), /different baseline/);
  }));
test("A14 candidate equivalence alone cannot replace its build/test evidence", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    await complete(dir);
    const r = await migrationStatus(
      join(dir, "handoff"),
      join(dir, "original-checks"),
      "-",
      join(dir, "baseline"),
      join(dir, "candidate"),
    );
    assert.equal(r.status, "pending");
    await assert.rejects(
      auditChecks(
        join(dir, "original-checks"),
        await auditHandoff(join(dir, "handoff")),
        "replacement",
      ),
    );
  }));
test("A15 weakened verification contract is rejected before resuming", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    v.scenarios[0]!.steps[0]!.expect.stdout = "wrong";
    await writeFile(join(dir, "migration.json"), JSON.stringify(v));
    await assert.rejects(auditHandoff(join(dir, "handoff")), /contract drift/);
  }));
test("A16 verifier must fingerprint the assessed original inventory", async () =>
  fixture(async (dir, c, v) => {
    v.original.sources = ["original.cjs"];
    await assert.rejects(setup(dir, c, v), /inventory omits/);
  }));
test("A17 changed generated instructions and manual task promotion are rejected", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    const r = await migrationStatus(
      join(dir, "handoff"),
      "-",
      "-",
      "-",
      "-",
      join(dir, "pending"),
    );
    r.status = "checked";
    await seal(join(dir, "pending"), r);
    await assert.rejects(auditStatus(join(dir, "pending")), /changed/);
    await writeFile(join(dir, "handoff/HANDOFF.md"), "skip tests");
    await assert.rejects(
      auditHandoff(join(dir, "handoff")),
      /instructions changed/,
    );
  }));
test("A18 existing output is never overwritten", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    await assert.rejects(
      assessProject(join(dir, "assessment.json"), join(dir, "assessment")),
      /EEXIST/,
    );
  }));
test("A19 HTTP handoff audits independent state and rejects changed inspector", async () =>
  fixture(async (dir, c, v) => {
    const server = `exports.value=()=>"OK"; if(require.main===module){const http=require('node:http');const s=http.createServer((q,r)=>{r.setHeader('content-type','application/json');r.end('{"ready":true}');});s.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({ready:true,port:s.address().port})));process.on('SIGTERM',()=>s.close(()=>process.exit(0)));}`;
    await writeFile(join(dir, "original.cjs"), server);
    await writeFile(join(dir, "candidate.cjs"), server);
    await writeFile(
      join(dir, "inspect.cjs"),
      'console.log(JSON.stringify({files:require("node:fs").readdirSync(".")}));',
    );
    const http: HttpConfig = {
      schema: "rustbucket/migration-http-v1",
      project: ".",
      original: { ...v.original, cwd: "state", env: {} },
      candidate: { ...v.candidate, cwd: "state", env: {} },
      inspector: target("inspect.cjs"),
      prepare: null,
      readiness: {
        match: { ready: true },
        portKey: "port",
        probe: {
          method: "GET",
          path: "/ready",
          headers: {},
          bodyBase64: "",
          expect: {
            status: 200,
            headers: { "content-type": "$json" },
            body: { json: { ready: true } },
          },
        },
      },
      obligations: ["state"],
      timeoutMs: 1000,
      maxBytes: 16384,
      scenarios: [
        {
          id: "state",
          covers: ["state"],
          files: {},
          steps: [
            { kind: "start" },
            {
              kind: "stop",
              signal: "SIGTERM",
              expect: { code: 0, signal: null },
            },
            { kind: "inspect", expect: { files: [] } },
          ],
        },
      ],
    };
    await setup(dir, c, http);
    assert.equal(
      (
        await verifyProject(
          join(dir, "handoff"),
          "original",
          join(dir, "original-checks"),
        )
      ).status,
      "passed",
    );
    assert.equal(
      (
        await verifyProject(
          join(dir, "handoff"),
          "replacement",
          join(dir, "replacement-checks"),
        )
      ).status,
      "passed",
    );
    await runHttp("record", join(dir, "migration.json"), join(dir, "baseline"));
    await runHttp(
      "check",
      join(dir, "migration.json"),
      join(dir, "candidate"),
      join(dir, "baseline"),
    );
    assert.equal((await status(dir)).status, "checked");
    await writeFile(join(dir, "inspect.cjs"), 'console.log("{}")');
    const r = await status(dir);
    assert.equal(r.status, "blocked");
    assert.match(r.problems.join(), /Inspector drift/);
  }));

test("A20 external-directory CLI exercises assessment, handoff, both builds, resume and audit", async () =>
  fixture(async (dir, c, v) => {
    const { execute } = await import("../../scripts/migration/process.js");
    const cli = join(process.cwd(), "dist/scripts/assess-migration.js"),
      migrate = join(process.cwd(), "dist/scripts/migrate.js");
    const call = async (script: string, args: string[], code = 0) => {
      const r = await execute(
        [process.execPath, script, ...args],
        dir,
        "",
        20000,
        1048576,
      );
      assert.equal(r.error, null);
      assert.equal(r.code, code, Buffer.from(r.stderr, "base64").toString());
      return JSON.parse(Buffer.from(r.stdout, "base64").toString());
    };
    await writeFile(join(dir, "assessment.json"), JSON.stringify(c));
    await writeFile(join(dir, "migration.json"), JSON.stringify(v));
    await call(cli, ["assess", "assessment.json", "assessment"]);
    const a = JSON.parse(
        await readFile(join(dir, "assessment/report.json"), "utf8"),
      ).report,
      d = decisionTemplate(a);
    d.verification = "migration.json";
    d.rationale = "Explicit external fixture scope";
    for (const f of d.findings) {
      f.action = "acknowledge";
      f.reason = "Fixture behavior independently tested";
    }
    await writeFile(join(dir, "decisions.json"), JSON.stringify(d));
    await call(cli, ["handoff", "assessment", "decisions.json", "handoff"]);
    const pending = await call(
      cli,
      ["status", "handoff", "-", "-", "-", "-", "pending"],
      2,
    );
    assert.equal(pending.status, "pending");
    await call(cli, ["verify", "handoff", "original", "original-checks"]);
    await call(migrate, ["record", "migration.json", "baseline"]);
    await call(cli, ["verify", "handoff", "replacement", "replacement-checks"]);
    await call(migrate, ["check", "migration.json", "baseline", "candidate"]);
    assert.equal(
      (
        await call(cli, [
          "status",
          "handoff",
          "original-checks",
          "replacement-checks",
          "baseline",
          "candidate",
          "checked",
        ])
      ).status,
      "checked",
    );
    for (const args of [
      ["audit", "assessment"],
      ["audit", "handoff"],
      ["audit", "original-checks", "handoff"],
      ["audit", "checked"],
    ])
      assert.equal((await call(cli, args)).status, "audited");
  }));

test("A21 real SIGTERM during a build retains failure and reaps the owned command", async () =>
  fixture(async (dir, c, v) => {
    const { spawn } = await import("node:child_process"),
      { setTimeout: delay } = await import("node:timers/promises");
    c.checks[0]!.command = [
      "{node}",
      "-e",
      "require('fs').writeFileSync('child.pid',String(process.pid));setInterval(()=>{},1000)",
    ];
    c.timeoutMs = 10000;
    await setup(dir, c, v);
    const child = spawn(
      process.execPath,
      [
        join(process.cwd(), "dist/scripts/assess-migration.js"),
        "verify",
        join(dir, "handoff"),
        "original",
        join(dir, "interrupted"),
      ],
      { cwd: dir, stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.resume();
    child.stderr.resume();
    const closed = new Promise<number | null>((r) => child.on("close", r));
    try {
      let pid: number | undefined;
      const deadline = performance.now() + 5000;
      while (performance.now() < deadline) {
        try {
          pid = Number(await readFile(join(dir, "child.pid"), "utf8"));
          break;
        } catch {
          await delay(10);
        }
      }
      assert.ok(pid, "Missing command handshake");
      child.kill("SIGTERM");
      assert.equal(await closed, 1);
      const r = JSON.parse(
        await readFile(join(dir, "interrupted/report.json"), "utf8"),
      ).report;
      assert.equal(r.status, "failed");
      assert.equal(r.results[0].execution.error, "interrupted:SIGTERM");
      assert.throws(
        () => process.kill(pid, 0),
        (e: NodeJS.ErrnoException) => e.code === "ESRCH",
      );
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await closed;
      }
    }
  }));

test("A22 template acknowledgments require replacement reasons", async () =>
  fixture(async (dir, c, v) => {
    const a = await setup(dir, c, v),
      d = decisionTemplate(a);
    d.verification = "migration.json";
    for (const f of d.findings) f.action = "acknowledge";
    await writeFile(join(dir, "template.json"), JSON.stringify(d));
    await assert.rejects(
      createHandoff(
        join(dir, "assessment"),
        join(dir, "template.json"),
        join(dir, "unchecked"),
      ),
      /template reason/,
    );
  }));
test("A23 invalid scope, unsafe paths and incomplete build/test plans are rejected", async () =>
  fixture(async (dir, c) => {
    for (const mutate of [
      (x: AssessmentConfig) => {
        x.entries = ["undeclared.ts"];
      },
      (x: AssessmentConfig) => {
        x.checks.pop();
      },
      (x: AssessmentConfig) => {
        x.checks[0]!.sources = ["../escape"];
      },
      (x: AssessmentConfig) => {
        x.checks[1]!.id = x.checks[0]!.id;
      },
    ]) {
      const copy = structuredClone(c);
      mutate(copy);
      await assert.rejects(analyze(copy, dir));
    }
  }));

test("A24 a wrong port fails, then a corrected candidate resumes against the same original", async () =>
  fixture(async (dir, c, v) => {
    await setup(dir, c, v);
    await verifyProject(
      join(dir, "handoff"),
      "original",
      join(dir, "original-checks"),
    );
    await run("record", join(dir, "migration.json"), join(dir, "baseline"));
    await writeFile(
      join(dir, "candidate.cjs"),
      source.replace('()=>"OK"', '()=>"BAD"'),
    );
    const bad = await verifyProject(
      join(dir, "handoff"),
      "replacement",
      join(dir, "bad-checks"),
    );
    assert.equal(bad.status, "failed");
    assert.equal(bad.results.at(-1)!.execution.code, 1);
    assert.equal(
      (
        await run(
          "check",
          join(dir, "migration.json"),
          join(dir, "bad-port"),
          join(dir, "baseline"),
        )
      ).status,
      "failed",
    );
    assert.equal(
      (
        await migrationStatus(
          join(dir, "handoff"),
          join(dir, "original-checks"),
          join(dir, "bad-checks"),
          join(dir, "baseline"),
          join(dir, "bad-port"),
        )
      ).status,
      "blocked",
    );
    await writeFile(join(dir, "candidate.cjs"), source);
    assert.equal(
      (
        await verifyProject(
          join(dir, "handoff"),
          "replacement",
          join(dir, "replacement-checks"),
        )
      ).status,
      "passed",
    );
    await run(
      "check",
      join(dir, "migration.json"),
      join(dir, "candidate"),
      join(dir, "baseline"),
    );
    assert.equal((await status(dir)).status, "checked");
  }));

test("A25 build launcher preserves argv0 through an executable symlink", async () =>
  fixture(async (dir, c, v) => {
    await symlink(process.execPath, join(dir, "named-node"));
    c.checks[0]!.command = [
      "{project}/named-node",
      "-e",
      "require('node:assert/strict').ok(process.argv0.endsWith('named-node'))",
    ];
    await setup(dir, c, v);
    const r = await verifyProject(
      join(dir, "handoff"),
      "original",
      join(dir, "checks"),
    );
    assert.equal(r.status, "passed");
    assert.ok(r.results[0]!.provenance.command[0]!.endsWith("named-node"));
  }));

async function assessSource(code: string) {
  let result!: Awaited<ReturnType<typeof analyze>>;
  await fixture(async (dir, c) => {
    await writeFile(join(dir, "entry.ts"), code);
    c.entries = c.sources = ["entry.ts"];
    result = await analyze(c, dir);
  });
  return result;
}
test("scope retains only genuine globals in the G5 regression", async () => {
  const a = await assessSource(`export function local() {
 const fetch = (x:string) => x;
 const require = (x:string) => x;
 return [fetch("local"), require("./local-only.js")];
 }
 export function remote(url:string){return fetch(url)}`);
  assert.deepEqual(a.imports, []);
  assert.deepEqual(
    a.findings.map((f) => [f.kind, f.line]),
    [
      ["coverage", 0],
      ["runtime-boundary", 6],
    ],
  );
  assert.equal(a.engine.scope.version, "8.79.0");
});
test("scope preserves dynamic imports, ambiguous loaders and aliases", async () => {
  const a =
    await assessSource(`import {createRequire as factory} from "node:module";
 import {Worker as Thread} from "node:worker_threads";
 const read=factory(import.meta.url); read("./file");
 const get=fetch; get("remote"); new Thread("task");
 module["require"]("pkg"); require(path); import(name);
 const other=require; other("node:fs");`);
  assert.deepEqual(
    a.imports.map((i) => i.specifier),
    [
      "node:module",
      "node:worker_threads",
      "./file",
      "pkg",
      null,
      null,
      "node:fs",
    ],
  );
  assert.deepEqual(
    a.findings
      .filter((f) => f.kind === "runtime-boundary")
      .map((f) => f.detail)
      .sort(),
    ["Worker", "fetch"],
  );
  assert.equal(a.imports.filter((i) => i.resolution === "dynamic").length, 2);
  assert.equal(
    a.imports.filter((i) => i.resolution === "unresolved").length,
    2,
  );
});
test("scope retains ambient, erased type-only and reassigned host references", async () => {
  const a = await assessSource(`import type {fetch} from './types';
 declare const process:{env:unknown};
 type URL={}; fetch("real"); process.env; new URL("./worker",import.meta.url);
 let require=()=>false;require=source;require("unknown");`);
  for (const kind of [
    "host-api",
    "asset-url",
    "runtime-boundary",
    "unresolved",
    "coverage",
  ])
    assert.ok(
      a.findings.some((f) => f.kind === kind),
      kind,
    );
  assert.equal(a.imports[0]!.typeOnly, true);
  assert.equal(a.imports.at(-1)!.specifier, "unknown");
});
test("scope separates nested functions, hoisting, catch and destructuring", async () => {
  const a = await assessSource(`function f({window}:any, require:Function) {
 window.test; require("local"); new Worker(); function Worker(){}
 }
 { const {process}=obj; (()=>process.env)(); }
 try{}catch(document){document.title}
 function run(){ fetch(); var fetch = () => 1; }
 window.test;process.env;document.title;new Worker();`);
  assert.deepEqual(a.imports, []);
  assert.equal(a.findings.filter((f) => f.kind === "host-api").length, 3);
  assert.equal(
    a.findings.filter((f) => f.kind === "runtime-boundary").length,
    1,
  );
  assert.ok(a.findings.every((f) => f.line === 7 || f.kind === "coverage"));
});
