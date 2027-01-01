// Stage the qualified readings example or the G6.8 JSON Server filter.
import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import assert from "node:assert/strict";
const [kind, from, to] = process.argv.slice(2);
assert.ok(["readings", "filter"].includes(kind));
const root = resolve(from),
  project = resolve(to);
mkdirSync(project);
const load = (name) => JSON.parse(readFileSync(join(root, name)));
const copy = (file) => {
  const dest = join(project, file);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(root, file), dest);
};
const fixtures = load("fixtures.json");
const native = kind === "readings";
const loops = native ? 200000 : 120;
let expected = 0;
for (const [i, w] of fixtures.workloads.entries()) {
  const times =
    Math.floor(loops / fixtures.workloads.length) +
    (i < loops % fixtures.workloads.length ? 1 : 0);
  expected += times * (native ? w.expected.total : w.expected.length);
}
let target;
if (native) {
  for (const file of [
    "package.json",
    "original.js",
    "original.ts",
    "contract.ts",
    "decide.mjs",
    "fixtures.json",
  ])
    copy(file);
  for (const name of [
    "manifest.json",
    "build.json",
    "native.node",
    ...Object.keys(load("generated/manifest.json").files),
  ])
    copy("generated/" + name);
  target = {
    file: "original.ts",
    name: "summarize",
    fixtures: "fixtures.json",
    optimized: true,
    prepare: true,
    helpers: "decide.mjs",
    binding: "generated",
    widths: [1, 64],
  };
} else {
  for (const file of [
    "package.json",
    "fixtures.json",
    "matches-where.js",
    "where-operators.js",
    "plan.js",
    "adapter.mjs",
  ])
    copy(file);
  target = {
    file: "adapter.mjs",
    name: "original",
    fixtures: "fixtures.json",
    optimized: true,
    finish: true,
    helpers: "adapter.mjs",
  };
}
writeFileSync(
  join(project, "workload.mjs"),
  `
import { readFileSync } from "node:fs"
import { ${target.name} as job } from "./${target.file}"
const data = JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url))).workloads.map(w=>${native ? "JSON.parse(w.input)" : "w.input"})
export function run(){
 let sum=0
 for(let i=0;i<${loops};i++)sum+=job(data[i%data.length]).${native ? "total" : "length"}
 return sum
}
`,
);
writeFileSync(
  join(project, "profile.json"),
  JSON.stringify(
    {
      schema: "rustbucket/profile-v1",
      entry: "workload.mjs",
      expected,
      timeoutMs: 30000,
      targets: [target],
    },
    null,
    2,
  ) + "\n",
);
