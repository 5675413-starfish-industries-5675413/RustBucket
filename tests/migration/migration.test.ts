import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonical } from "../verification/compare.js";
import { validateConfig, type Config } from "../../scripts/migration/config.js";
import { audit, hash, run } from "../../scripts/migration/runner.js";
import { execute } from "../../scripts/migration/process.js";

const implementation = `const fs=require('node:fs');if(process.argv[2]==='write')fs.writeFileSync('state.txt','saved');process.stdout.write(fs.readFileSync('state.txt'));`;
function config(): Config {
  const expect = {
    code: 0,
    stdout: "saved",
    stderr: "",
    files: { "state.txt": "saved" },
  };
  return {
    schema: "rustbucket/migration-cli-v1",
    project: ".",
    original: {
      command: ["{node}", "{project}/original.cjs"],
      sources: ["original.cjs"],
    },
    candidate: {
      command: ["{node}", "{project}/candidate.cjs"],
      sources: ["candidate.cjs"],
    },
    obligations: ["persist"],
    timeoutMs: 2000,
    maxBytes: 4096,
    scenarios: [
      {
        id: "restart",
        covers: ["persist"],
        files: {},
        steps: [
          { args: ["write"], stdin: "", expect },
          { args: ["read"], stdin: "", expect },
        ],
      },
    ],
  };
}
async function fixture(fn: (dir: string, path: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "migration-v1-")),
    path = join(dir, "config.json");
  try {
    await writeFile(path, JSON.stringify(config()));
    await writeFile(join(dir, "original.cjs"), implementation);
    await writeFile(join(dir, "candidate.cjs"), implementation);
    await fn(dir, path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
test("M01 an existing baseline cannot be overwritten", async () =>
  fixture(async (dir, path) => {
    assert.equal(
      (await run("record", path, join(dir, "baseline"))).status,
      "passed",
    );
    await assert.rejects(run("record", path, join(dir, "baseline")), {
      code: "EEXIST",
    });
    assert.equal((await audit(join(dir, "baseline"))).status, "passed");
  }));
test("M02 record/check/audit succeeds with complete evidence", async () =>
  fixture(async (dir, path) => {
    await run("record", path, join(dir, "baseline"));
    const r = await run(
      "check",
      path,
      join(dir, "checked"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "passed");
    assert.equal(r.observations.length, 2);
    assert.equal((await audit(join(dir, "checked"))).status, "passed");
  }));
test("M03 matching wrong programs cannot pass the independent oracle", async () =>
  fixture(async (dir, path) => {
    await writeFile(join(dir, "original.cjs"), "process.stdout.write('saved')");
    const r = await run("record", path, join(dir, "baseline"));
    assert.equal(r.status, "failed");
    assert.match(r.problems.join(), /oracle/);
  }));
test("M04 missing persistence fails even with matching stdout", async () =>
  fixture(async (dir, path) => {
    await run("record", path, join(dir, "baseline"));
    await writeFile(
      join(dir, "candidate.cjs"),
      "process.stdout.write('saved')",
    );
    const r = await run(
      "check",
      path,
      join(dir, "checked"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "failed");
    assert.match(r.problems.join(), /files/);
  }));
test("M05 original drift blocks candidate execution", async () =>
  fixture(async (dir, path) => {
    await run("record", path, join(dir, "baseline"));
    await writeFile(join(dir, "original.cjs"), implementation + "// changed");
    const r = await run(
      "check",
      path,
      join(dir, "checked"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "failed");
    assert.equal(r.observations.length, 0);
    assert.match(r.problems.join(), /drift/);
  }));
test("M06 modified frozen expectations cannot legitimize a changed candidate", async () =>
  fixture(async (dir, path) => {
    await run("record", path, join(dir, "baseline"));
    const c = config();
    c.scenarios[0]!.steps[0]!.expect.stdout = "other";
    await writeFile(path, JSON.stringify(c));
    const r = await run(
      "check",
      path,
      join(dir, "checked"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "failed");
    assert.equal(r.observations.length, 0);
  }));
for (const reseal of [false, true])
  test(`M07 audit rejects altered observations, resealed=${reseal}`, async () =>
    fixture(async (dir, path) => {
      await run("record", path, join(dir, "baseline"));
      const p = join(dir, "baseline/report.json"),
        e = JSON.parse(await readFile(p, "utf8"));
      e.report.observations[0].stdout = Buffer.from("wrong").toString("base64");
      if (reseal) e.sha256 = hash(canonical(e.report));
      await writeFile(p, JSON.stringify(e));
      await assert.rejects(audit(join(dir, "baseline")));
    }));
test("M08 audit rejects a resealed omitted case", async () =>
  fixture(async (dir, path) => {
    await run("record", path, join(dir, "baseline"));
    const p = join(dir, "baseline/report.json"),
      e = JSON.parse(await readFile(p, "utf8"));
    e.report.observations.pop();
    e.sha256 = hash(canonical(e.report));
    await writeFile(p, JSON.stringify(e));
    await assert.rejects(audit(join(dir, "baseline")));
  }));
test("M09 timeouts fail and return bounded diagnostics", async () =>
  fixture(async (dir) => {
    const start = performance.now();
    const r = await execute(
      [process.execPath, "-e", "setInterval(()=>{},1000)"],
      dir,
      "",
      100,
      1024,
    );
    assert.equal(r.error, "timeout");
    assert.ok(performance.now() - start < 3000);
  }));
test("M10 output overflow is not truncated success", async () =>
  fixture(async (dir) => {
    const r = await execute(
      [process.execPath, "-e", "process.stdout.write('x'.repeat(100000))"],
      dir,
      "",
      2000,
      1024,
    );
    assert.equal(r.error, "output-limit");
  }));
test("M11 missing executable produces retained failed report", async () =>
  fixture(async (dir, path) => {
    const c = config();
    c.original.command = ["/nonexistent/rustbucket-migration-program"];
    await writeFile(path, JSON.stringify(c));
    const r = await run("record", path, join(dir, "baseline"));
    assert.equal(r.status, "failed");
    await assert.rejects(audit(join(dir, "baseline")));
  }));
test("M12 unsafe paths, uncovered obligations, empty cases and unknown config rejected", () => {
  for (const alter of [
    (c: Config) => {
      c.scenarios = [];
    },
    (c: Config) => {
      c.obligations.push("uncovered");
    },
    (c: Config) => {
      c.scenarios[0]!.files = { "../escape": "bad" };
    },
    (c: Config) => {
      Object.assign(c, { ignoreErrors: true });
    },
  ]) {
    const c = config();
    alter(c);
    assert.throws(() => validateConfig(c));
  }
});
test("M13 arguments remain literal and ambient secrets are not inherited", async () =>
  fixture(async (dir) => {
    process.env.RUSTBUCKET_MIGRATION_TEST_SECRET = "should-not-inherit";
    try {
      const r = await execute(
        [
          process.execPath,
          "-e",
          "process.stdout.write(process.argv[1]+'|'+String(process.env.RUSTBUCKET_MIGRATION_TEST_SECRET))",
          "$(touch escaped)",
        ],
        dir,
        "",
        2000,
        1024,
      );
      assert.equal(
        Buffer.from(r.stdout, "base64").toString(),
        "$(touch escaped)|undefined",
      );
      assert.equal(r.error, null);
    } finally {
      delete process.env.RUSTBUCKET_MIGRATION_TEST_SECRET;
    }
  }));
test("M14 child signals cannot count as expected application errors", async () =>
  fixture(async (dir) => {
    const r = await execute(
      [process.execPath, "-e", "process.kill(process.pid,'SIGTERM')"],
      dir,
      "",
      2000,
      1024,
    );
    assert.equal(r.code, null);
    assert.equal(r.signal, "SIGTERM");
  }));
test("M15 symlink output refuses unsupported file effects", async () =>
  fixture(async (dir, path) => {
    await writeFile(
      join(dir, "original.cjs"),
      "require('node:fs').symlinkSync('/etc/hosts','state.txt')",
    );
    const r = await run("record", path, join(dir, "baseline"));
    assert.equal(r.status, "failed");
    assert.match(r.problems.join(), /Symlink/);
  }));

test("M16 prototype-named files remain observable", async () =>
  fixture(async (dir, path) => {
    const c = config();
    const files = Object.fromEntries([["__proto__", "kept"]]);
    c.scenarios = [
      {
        id: "prototype",
        covers: ["persist"],
        files: {},
        steps: [
          {
            args: [],
            stdin: "",
            expect: { code: 0, stdout: "", stderr: "", files },
          },
        ],
      },
    ];
    await writeFile(path, JSON.stringify(c));
    const source = "require('node:fs').writeFileSync('__proto__','kept')";
    await writeFile(join(dir, "original.cjs"), source);
    await writeFile(join(dir, "candidate.cjs"), source);
    assert.equal(
      (await run("record", path, join(dir, "baseline"))).status,
      "passed",
    );
    assert.equal(
      (await run("check", path, join(dir, "checked"), join(dir, "baseline")))
        .status,
      "passed",
    );
  }));

test("M17 changed stderr and exit code are behavioral mismatches", async () =>
  fixture(async (dir, path) => {
    await run("record", path, join(dir, "baseline"));
    await writeFile(
      join(dir, "candidate.cjs"),
      implementation + "process.stderr.write('extra');process.exitCode=7;",
    );
    const r = await run(
      "check",
      path,
      join(dir, "checked"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "failed");
    assert.match(r.problems.join(), /oracle/);
  }));

for (const signal of ["SIGINT", "SIGTERM"] as const)
  test(`M18 parent ${signal} terminates the owned command and removes its listener`, async () =>
    fixture(async (dir) => {
      const before = process.listenerCount(signal);
      const execution = execute(
        [process.execPath, "-e", "setInterval(()=>{},1000)"],
        dir,
        "",
        2000,
        1024,
      );
      assert.equal(process.listenerCount(signal), before + 1);
      process.emit(signal, signal);
      const result = await execution;
      assert.equal(result.error, `interrupted:${signal}`);
      assert.equal(result.signal, "SIGKILL");
      assert.equal(process.listenerCount(signal), before);
    }));
