import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonical } from "../verification/compare.js";
import { hash } from "../../scripts/migration/runner.js";
import { auditHttp, runHttp } from "../../scripts/migration/http-runner.js";
import { HttpServer } from "../../scripts/migration/http-process.js";
import {
  strictJson,
  validateHttpConfig,
  type HttpConfig,
  type RequestSpec,
} from "../../scripts/migration/http-config.js";

const source = `const http=require('node:http'),fs=require('node:fs');
const server=http.createServer(async(req,res)=>{
 if(req.url==='/hang')return;
 if(req.url==='/large'){res.end('x'.repeat(100000));return;}
 if(req.url==='/redirect'){res.writeHead(302,{location:'/bytes'});res.end();return;}
 if(req.url==='/ready-other'){res.setHeader('content-type','application/json; charset=UTF-8');res.end(process.env.MODE==='duplicate'?'[{}, {"x":1,"x":2}]':'{"kind":"fixture","alive":1}');return;}
 if(req.method==='POST') {let b=[];for await(const c of req)b.push(c);const data=Buffer.concat(b);if(process.env.MODE!=='forget')fs.writeFileSync('payload.bin',data);res.writeHead(201,{'content-type':'application/json'});res.end(JSON.stringify({accepted:data.length}));return;}
 res.end(fs.readFileSync('payload.bin'));
});
server.listen(0,'127.0.0.1',()=>{if(process.env.MODE!=='silent')console.log(JSON.stringify({boot:'🦀',socket:server.address().port}));});
process.on('SIGTERM',()=>{if(process.env.MODE!=='stuck')server.close(()=>process.exit(0));});
`;
const inspector =
  "const fs=require('node:fs');console.log(JSON.stringify({hex:fs.existsSync('payload.bin')?fs.readFileSync('payload.bin').toString('hex'):''}));";
const json = (status: number, value: unknown) => ({
  status,
  headers: { "content-type": "$json" },
  body: { json: value },
});
const probe: RequestSpec = {
  method: "GET",
  path: "/ready-other",
  headers: {},
  bodyBase64: "",
  expect: json(200, { alive: 1, kind: "fixture" }),
};
function config(): HttpConfig {
  const raw = Buffer.from([255, 0, 123, 125]).toString("base64");
  return {
    schema: "rustbucket/migration-http-v1",
    project: ".",
    original: {
      command: ["{node}", "{project}/original.cjs"],
      sources: ["original.cjs"],
      cwd: "state",
      env: {},
    },
    candidate: {
      command: ["{node}", "{project}/candidate.cjs"],
      sources: ["candidate.cjs"],
      cwd: "state",
      env: {},
    },
    inspector: {
      command: ["{node}", "{project}/inspect.cjs"],
      sources: ["inspect.cjs"],
    },
    prepare: null,
    readiness: { match: { boot: "🦀" }, portKey: "socket", probe },
    timeoutMs: 1000,
    maxBytes: 4096,
    obligations: ["raw", "persist"],
    scenarios: [
      {
        id: "raw-restart",
        covers: ["raw", "persist"],
        files: {},
        steps: [
          { kind: "start" },
          {
            kind: "request",
            method: "POST",
            path: "/bytes",
            headers: {},
            bodyBase64: raw,
            expect: json(201, { accepted: 4 }),
          },
          {
            kind: "request",
            method: "GET",
            path: "/bytes",
            headers: {},
            bodyBase64: "",
            expect: { status: 200, headers: {}, body: { base64: raw } },
          },
          {
            kind: "stop",
            signal: "SIGTERM",
            expect: { code: 0, signal: null },
          },
          { kind: "inspect", expect: { hex: "ff007b7d" } },
          { kind: "start" },
          {
            kind: "request",
            method: "GET",
            path: "/bytes",
            headers: {},
            bodyBase64: "",
            expect: { status: 200, headers: {}, body: { base64: raw } },
          },
          {
            kind: "stop",
            signal: "SIGKILL",
            expect: { code: null, signal: "SIGKILL" },
          },
          { kind: "inspect", expect: { hex: "ff007b7d" } },
        ],
      },
    ],
  };
}
async function fixture(
  fn: (dir: string, path: string, c: HttpConfig) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "migration-http-")),
    path = join(dir, "config.json"),
    c = config();
  try {
    await writeFile(path, JSON.stringify(c));
    await writeFile(join(dir, "original.cjs"), source);
    await writeFile(join(dir, "candidate.cjs"), source);
    await writeFile(join(dir, "inspect.cjs"), inspector);
    await fn(dir, path, c);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
test("HTTP01 arbitrary readiness, raw bytes, graceful/forced restart and inspection", async () =>
  fixture(async (dir, path) => {
    assert.equal(
      (await runHttp("record", path, join(dir, "baseline"))).status,
      "passed",
    );
    const r = await runHttp(
      "check",
      path,
      join(dir, "check"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "passed");
    assert.equal(r.observations.length, 9);
    assert.equal((await auditHttp(join(dir, "check"))).status, "passed");
  }));
test("HTTP02 candidate acknowledging without persistence fails", async () =>
  fixture(async (dir, path, c) => {
    const s = c.scenarios[0]!.steps;
    c.scenarios[0]!.steps = [s[0]!, s[1]!, s[3]!, s[4]!];
    await writeFile(path, JSON.stringify(c));
    await runHttp("record", path, join(dir, "baseline"));
    c.candidate.env.MODE = "forget";
    await writeFile(path, JSON.stringify(c));
    const r = await runHttp(
      "check",
      path,
      join(dir, "check"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "failed");
    assert.match(r.problems.join(), /oracle/);
    await assert.rejects(auditHttp(join(dir, "check")));
  }));
test("HTTP03 wrong original cannot establish baseline", async () =>
  fixture(async (dir, path, c) => {
    const step = c.scenarios[0]!.steps.at(-1)!;
    assert.equal(step.kind, "inspect");
    step.expect = { hex: "wrong" };
    await writeFile(path, JSON.stringify(c));
    assert.equal(
      (await runHttp("record", path, join(dir, "baseline"))).status,
      "failed",
    );
  }));
test("HTTP04 changed independent inspector blocks replay before startup", async () =>
  fixture(async (dir, path) => {
    await runHttp("record", path, join(dir, "baseline"));
    await writeFile(join(dir, "inspect.cjs"), inspector + "// changed");
    const r = await runHttp(
      "check",
      path,
      join(dir, "check"),
      join(dir, "baseline"),
    );
    assert.equal(r.status, "failed");
    assert.equal(r.observations.length, 0);
    assert.match(r.problems.join(), /drift/);
  }));
for (const mode of ["silent", "duplicate", "stuck"])
  test(`HTTP05 ${mode} startup/shutdown cannot pass`, async () =>
    fixture(async (dir, path, c) => {
      c.original.env.MODE = mode;
      c.timeoutMs = 100;
      await writeFile(path, JSON.stringify(c));
      const r = await runHttp("record", path, join(dir, "baseline"));
      assert.equal(r.status, "failed");
      assert.equal(r.logs.length, 1);
      assert.ok((r.logs[0] as { exit: unknown }).exit);
    }));
for (const endpoint of ["/hang", "/large"])
  test(`HTTP06 ${endpoint} fails bounded transport`, async () =>
    fixture(async (dir, path, c) => {
      c.timeoutMs = 200;
      c.maxBytes = 1024;
      const step = c.scenarios[0]!.steps[1]!;
      assert.equal(step.kind, "request");
      step.path = endpoint;
      await writeFile(path, JSON.stringify(c));
      const r = await runHttp("record", path, join(dir, "baseline"));
      assert.equal(r.status, "failed");
      assert.match(r.problems.join(), /deadline|byte limit/);
    }));
test("HTTP07 redirects are observed without following", async () =>
  fixture(async (dir, path, c) => {
    const s = c.scenarios[0]!.steps;
    s.splice(1, 0, {
      kind: "request",
      method: "GET",
      path: "/redirect",
      headers: {},
      bodyBase64: "",
      expect: {
        status: 302,
        headers: { location: "/bytes" },
        body: { base64: "" },
      },
    });
    await writeFile(path, JSON.stringify(c));
    assert.equal(
      (await runHttp("record", path, join(dir, "baseline"))).status,
      "passed",
    );
  }));
test("HTTP08 resealed changed raw observations fail offline audit", async () =>
  fixture(async (dir, path) => {
    await runHttp("record", path, join(dir, "baseline"));
    const p = join(dir, "baseline/report.json"),
      e = JSON.parse(await readFile(p, "utf8"));
    e.report.observations[1].raw.bodyBase64 =
      Buffer.from('{"accepted":3}').toString("base64");
    e.sha256 = hash(canonical(e.report));
    await writeFile(p, JSON.stringify(e));
    await assert.rejects(auditHttp(join(dir, "baseline")));
  }));
test("HTTP09 missing observations fail offline audit", async () =>
  fixture(async (dir, path) => {
    await runHttp("record", path, join(dir, "baseline"));
    const p = join(dir, "baseline/report.json"),
      e = JSON.parse(await readFile(p, "utf8"));
    e.report.observations.pop();
    e.sha256 = hash(canonical(e.report));
    await writeFile(p, JSON.stringify(e));
    await assert.rejects(auditHttp(join(dir, "baseline")));
  }));
test("HTTP10 unsafe inspection order, paths and base64 rejected", () => {
  for (const change of [
    (c: HttpConfig) => {
      c.scenarios[0]!.steps.splice(1, 0, { kind: "inspect", expect: {} });
    },
    (c: HttpConfig) => {
      const s = c.scenarios[0]!.steps[1]!;
      assert.equal(s.kind, "request");
      s.path = "http://example.com";
    },
    (c: HttpConfig) => {
      const s = c.scenarios[0]!.steps[1]!;
      assert.equal(s.kind, "request");
      s.bodyBase64 = "%%%";
    },
  ]) {
    const c = config();
    change(c);
    assert.throws(() => validateHttpConfig(c));
  }
});
test("HTTP11 duplicate escaped keys and unsafe numbers are not normalized", () => {
  for (const text of [
    '{"x":1,"\\u0078":2}',
    '[{"nested":{"x":1,"x":2}}]',
    "9007199254740993",
    "1e400",
    "-0",
  ])
    assert.throws(() => strictJson(text));
  assert.deepEqual(
    strictJson('{"x":[{"x":1},{"x":2}],"text":"{\\\"x\\\":0}"}'),
    { x: [{ x: 1 }, { x: 2 }], text: '{"x":0}' },
  );
});
test("HTTP12 independent state preparation and failing inspector", async () =>
  fixture(async (dir, path, c) => {
    await writeFile(
      join(dir, "prepare.cjs"),
      "require('node:fs').writeFileSync('payload.bin','')",
    );
    c.prepare = {
      command: ["{node}", "{project}/prepare.cjs"],
      sources: ["prepare.cjs"],
    };
    await writeFile(path, JSON.stringify(c));
    assert.equal(
      (await runHttp("record", path, join(dir, "baseline"))).status,
      "passed",
    );
    await writeFile(join(dir, "inspect.cjs"), "process.exit(7)");
    const r = await runHttp("record", path, join(dir, "failed"));
    assert.equal(r.status, "failed");
    assert.match(r.problems.join(), /Inspector failed/);
    assert.equal((r.observations.at(-1)!.raw as { code: number }).code, 7);
  }));
test("HTTP13 failed preparation is retained and cannot run service", async () =>
  fixture(async (dir, path, c) => {
    await writeFile(join(dir, "prepare.cjs"), "process.exit(9)");
    c.prepare = {
      command: ["{node}", "{project}/prepare.cjs"],
      sources: ["prepare.cjs"],
    };
    await writeFile(path, JSON.stringify(c));
    const r = await runHttp("record", path, join(dir, "baseline"));
    assert.equal(r.status, "failed");
    assert.equal(r.observations.length, 0);
    assert.equal(r.preparations[0]!.code, 9);
  }));
test("HTTP14 parent interruption reaps server and removes signal handler", async () =>
  fixture(async (dir, _path, c) => {
    const before = process.listenerCount("SIGTERM");
    const server = new HttpServer(
      [process.execPath, join(dir, "original.cjs")],
      dir,
      {},
      c,
    );
    try {
      await server.ready();
      process.emit("SIGTERM", "SIGTERM");
      await server.closed;
      assert.throws(() => server.assertLive(), /interrupted/);
      await server.cleanup();
      assert.equal(process.listenerCount("SIGTERM"), before);
    } finally {
      await server.cleanup();
    }
  }));

for (const fault of ["error", "exit"] as const)
  test(`HTTP15 contradictory process ${fault} cannot pass resealed audit`, async () =>
    fixture(async (dir, path) => {
      await runHttp("record", path, join(dir, "baseline"));
      const p = join(dir, "baseline/report.json"),
        e = JSON.parse(await readFile(p, "utf8"));
      if (fault === "error") e.report.logs[0].error = "interrupted:SIGTERM";
      else e.report.logs[0].exit = { code: 7, signal: null };
      e.sha256 = hash(canonical(e.report));
      await writeFile(p, JSON.stringify(e));
      await assert.rejects(auditHttp(join(dir, "baseline")));
    }));

for (const fault of ["runtime", "inspector", "prepare"] as const)
  test(`HTTP16 changed ${fault} cannot pass resealed comparison audit`, async () =>
    fixture(async (dir, path, c) => {
      await writeFile(join(dir, "prepare.cjs"), "process.exit(0)");
      c.prepare = {
        command: ["{node}", "{project}/prepare.cjs"],
        sources: ["prepare.cjs"],
      };
      await writeFile(path, JSON.stringify(c));
      await runHttp("record", path, join(dir, "baseline"));
      await runHttp("check", path, join(dir, "check"), join(dir, "baseline"));
      const p = join(dir, "check/report.json"),
        e = JSON.parse(await readFile(p, "utf8"));
      if (fault === "runtime") e.report.platform.node = "v0.0.0";
      else e.report.provenance[fault].executableSha256 = "0".repeat(64);
      e.sha256 = hash(canonical(e.report));
      await writeFile(p, JSON.stringify(e));
      await assert.rejects(auditHttp(join(dir, "check")), /drift/i);
    }));
