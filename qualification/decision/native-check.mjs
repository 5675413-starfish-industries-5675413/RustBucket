// Run destructive negative controls only on small, disposable copies of the example.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { resolve, join, basename } from "node:path";
const example = resolve(process.argv[2]),
  root = resolve(process.argv[3]);
const cli = join(import.meta.dirname, "../../distribution/decision/cli.mjs");
const read = (p) => JSON.parse(readFileSync(p));
const plan = read(join(example, "plan.json"));
assert.equal(plan.component, "readings");
assert.equal(plan.binding, "generated");
mkdirSync(root);
for (const [id, mutate, expected] of [
  [
    "activation",
    (p) => {
      const f = p("fixtures.json"),
        fixtures = read(f);
      fixtures.activation[0].expected.total++;
      writeFileSync(f, JSON.stringify(fixtures));
    },
    /native activation failed/,
  ],
  [
    "artifact",
    (p) => writeFileSync(p("generated/native.node"), "unavailable"),
    /native activation failed/,
  ],
  [
    "dispatch",
    (p) => {
      const f = p("fixtures.json"),
        fixtures = read(f);
      fixtures.workloads[0].items++;
      writeFileSync(f, JSON.stringify(fixtures));
    },
    /wrong chunk count/,
  ],
  [
    "wrapper",
    (p) =>
      writeFileSync(p("generated/index.mjs"), "throw Error('not a wrapper')"),
    /changed binding wrapper/,
  ],
]) {
  const dir = join(root, id),
    p = (name) => join(dir, name);
  mkdirSync(dir);
  for (const name of [
    "plan.json",
    "package.json",
    "fixtures.json",
    "original.ts",
    "original.js",
    "contract.ts",
    "component.rs",
    "decide.mjs",
    "generated",
  ])
    cpSync(join(example, name), p(name), {
      recursive: true,
      filter: (src) => basename(src) !== "target",
    });
  mutate(p);
  const run = spawnSync(
    process.execPath,
    [cli, "run", "plan.json", "evidence"],
    { cwd: dir, encoding: "utf8", timeout: 60000 },
  );
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, expected);
  assert.ok(existsSync(p("evidence/invalid.json")));
  assert.ok(!existsSync(p("evidence/index.json")));
  console.log("Rejected", id);
}
