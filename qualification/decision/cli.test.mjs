import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { sha } from "../../distribution/decision/protocol.mjs";
const cli = join(import.meta.dirname, "../../distribution/decision/cli.mjs");
function setup(t, source = "export const original=x=>x*2") {
  const root = mkdtempSync(join(tmpdir(), "decision-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = (f) => join(root, f);
  const write = (f, s) =>
    writeFileSync(path(f), typeof s === "string" ? s : JSON.stringify(s));
  const read = (f) => JSON.parse(readFileSync(path(f)));
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      timeout: 30000,
      encoding: "utf8",
    });
  write("adapter.mjs", source);
  write("plan.json", {
    schema: "rustbucket/decision-v1",
    component: "double",
    adapter: "adapter.mjs",
    sources: [],
    fixtures: "data.json",
    binding: null,
    widths: [],
    optimized: false,
    timeoutMs: 2000,
  });
  write("data.json", {
    activation: [],
    workloads: [
      { id: "one", items: 1, repeats: 4, primary: true, input: 3, expected: 6 },
    ],
  });
  return { path, write, read, run };
}
test("external project, no native build, immutable output, independent pinned offline audit", (t) => {
  const { path, write, read, run } = setup(t);
  const result = run("run", "plan.json", "series");
  assert.equal(result.status, 0, result.stderr);
  const { indexSha256, decision } = JSON.parse(result.stdout);
  assert.equal(decision.action, "investigate");
  assert.equal(run("run", "plan.json", "series").status, 1);
  assert.equal(existsSync(path("series/invalid.json")), false);
  write("adapter.mjs", "throw Error('audit must not load project code')");
  assert.equal(run("audit", "series", indexSha256).status, 0);
  assert.equal(run("audit", "series", "a".repeat(64)).status, 1);
  const index = read("series/index.json");
  const row = index.rows[0];
  const file = "series/" + row[0];
  const trial = read(file);
  trial.observations[0].rollbackNativeCalls = 1;
  write(file, trial);
  assert.equal(run("audit", "series", indexSha256).status, 1);
  row[1] = sha(readFileSync(path(file)));
  write("series/index.json", index);
  const pin = sha(readFileSync(path("series/index.json")));
  assert.equal(run("audit", "series", pin).status, 1);
});
for (const [name, code] of [
  ["incorrect result", "export const original=x=>x"],
  ["async result", "export const original=async x=>x*2"],
  [
    "changed source",
    "import {appendFileSync} from 'node:fs';appendFileSync('adapter.mjs',' '); export const original=x=>x*2",
  ],
  ["timeout", "export function original(){while(true){}}"],
]) {
  test("reject " + name + " and preserve invalid run", (t) => {
    const { run, path, read, write } = setup(t, code);
    if (name === "timeout")
      write("plan.json", { ...read("plan.json"), timeoutMs: 250 });
    const result = run("run", "plan.json", "out");
    assert.equal(result.status, 1);
    assert.ok(existsSync(path("out/invalid.json")));
    assert.ok(!existsSync(path("out/index.json")));
    if (name === "timeout") assert.match(result.stderr, /ETIMEDOUT/);
    if (name === "changed source") assert.match(result.stderr, /project drift/);
  });
}
