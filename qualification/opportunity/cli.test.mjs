import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha } from "../../distribution/decision/protocol.mjs";
const cli = join(import.meta.dirname, "../../distribution/opportunity/cli.mjs");
function example(t) {
  const root = mkdtempSync(join(tmpdir(), "rb-opportunities-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "app"));
  const put = (f, v) =>
    writeFileSync(join(root, f), typeof v === "string" ? v : JSON.stringify(v));
  const read = (f) => JSON.parse(readFileSync(join(root, f)));
  const call = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      encoding: "utf8",
      timeout: 60000,
    });
  const ok = (...args) => {
    const r = call(...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const config = {
    schema: "rustbucket/profile-v1",
    entry: "run.mjs",
    targets: [{ file: "work.ts", name: "evaluate", fixtures: "cases.json" }],
    expected: 42,
    timeoutMs: 10000,
  };
  put("app/package.json", { type: "module", private: true });
  put(
    "app/work.ts",
    `export function evaluate(x:number){let v=x;for(let i=0;i<5000;i++){v=(v+1)%1000003}return v}
export async function asyncTask(x:number){return x}
export const host = (x:string)=>process.env[x]
export const multiple = (x:number,y:number)=>x+y
function inside(x:number){return x}`,
  );
  put(
    "app/run.mjs",
    `import {evaluate} from './work.ts'
 export function run(){let n=42;for(let i=0;i<40000;i++)n=evaluate(n)-5000;return n}`,
  );
  put("app/cases.json", {
    activation: [],
    workloads: [
      {
        id: "example",
        primary: true,
        items: 1,
        repeats: 80,
        input: 42,
        expected: 5042,
      },
    ],
  });
  put("app/profile.json", config);
  return { root, ok, call, put, read, config };
}
test("scan never executes the project and reports unsupported boundaries", (t) => {
  const { ok, read, put, root } = example(t);
  put(
    "app/run.mjs",
    "import {writeFileSync} from 'node:fs';writeFileSync('marker','bad');throw Error()",
  );
  ok("scan", "app", "static");
  assert.ok(!existsSync(join(root, "app/marker")));
  const list = read("static/scan.json").candidates;
  for (const [name, flag] of [
    ["host", "host-api"],
    ["inside", "not-direct-export"],
    ["multiple", "requires-one-argument"],
    ["asyncTask", "async-or-generator"],
  ])
    assert.ok(list.find((c) => c.name === name).reasons.includes(flag));
});
test("fresh TypeScript project from relative paths, pinned bench, audit, link and drift rejection", (t) => {
  const { ok, call, read, put, root } = example(t);
  const profile = ok("profile", "app/profile.json", "result");
  const pin = profile.indexSha256,
    id = profile.ready[0];
  assert.ok(id);
  assert.deepEqual(ok("audit", "result", pin), profile);
  const linked = ok("bench", "result", pin, id, "app", "job");
  assert.equal(linked.component, id);
  assert.equal(linked.launches, 12);
  assert.deepEqual(
    ok("link", "result", pin, id, "job/evidence", linked.indexSha256),
    linked,
  );
  assert.equal(call("link", "result", pin, id, "job/evidence", pin).status, 1);
  assert.equal(call("audit", "result", "0".repeat(64)).status, 1);
  assert.equal(call("profile", "app/profile.json", "result").status, 1);
  put("app/work.ts", "throw Error('audit must never execute project')");
  assert.equal(call("bench", "result", pin, id, "app", "drift").status, 1);
  assert.ok(!existsSync(join(root, "drift/evidence")));
  assert.deepEqual(ok("audit", "result", pin), profile);
  const index = read("result/index.json");
  const report = read("result/report.json");
  report.ranked[0].calls++;
  put("result/report.json", report);
  index["report.json"] = sha(JSON.stringify(report));
  put("result/index.json", index);
  assert.equal(call("audit", "result", sha(JSON.stringify(index))).status, 1);
});
test("a wrong workload result prevents evidence and keeps a failure marker", (t) => {
  const { put, config, call, root } = example(t);
  put("app/profile.json", { ...config, expected: 7 });
  const r = call("profile", "app/profile.json", "bad");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /workload output mismatch/);
  assert.ok(existsSync(join(root, "bad/invalid.json")));
  assert.ok(!existsSync(join(root, "bad/index.json")));
});
test("a hung workload is time bounded", (t) => {
  const { put, config, call } = example(t);
  put("app/run.mjs", "export function run(){while(true){}}");
  put("app/profile.json", { ...config, timeoutMs: 350 });
  const r = call("profile", "app/profile.json", "bad");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /ETIMEDOUT/);
});
