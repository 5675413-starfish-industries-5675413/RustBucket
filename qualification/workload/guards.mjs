import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { readFileSync, writeFileSync, cpSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { cli, save, json } from "../implementation/common.mjs";
import { digest } from "../../distribution/implement/profile.mjs";
const root = resolve(process.argv[2]),
  file = (f) => join(root, f);
const td = readFileSync(file("short"), "utf8").trim();
const plans = json(file("plans.json")),
  plan = plans.bulk;
const trace = join(td, "training/train-bulk.trace");
const args = [
  "plan-route",
  file("distance"),
  plan.candidate,
  plan.verified,
  file("distance-profile.json"),
  plan.profile,
  trace,
  plan.observation,
];
const run = (a) =>
  spawnSync(process.execPath, [cli, ...a], {
    encoding: "utf8",
    timeout: 30000,
  });
assert.deepEqual(JSON.parse(run(args).stdout), plan);
const fail = (a) => assert.equal(run(a).status, 1);
for (const k of [2, 3, 5, 7]) fail(args.with(k, "a".repeat(64)));
const records = readFileSync(trace, "utf8")
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s));
for (const [key, value] of Object.entries({
  profile: "stale",
  projected: -1,
  mode: "workload",
  loads: 1,
})) {
  const copy = structuredClone(records);
  copy[0].editDistance[key] = value;
  const text = copy.map((x) => JSON.stringify(x)).join("\n");
  const path = file("invalid-" + key + ".jsonl");
  writeFileSync(path, text, { flag: "wx" });
  fail(args.with(6, path).with(7, digest(text)));
}
const missing = file("missing");
cpSync(file("distance"), missing, {
  recursive: true,
  filter: (p) => !["native.node", "target"].includes(p.split("/").at(-1)),
});
const key = json(file("distance/candidate.json")).models[0].key;
const probe = spawnSync(
  process.execPath,
  [
    "--import=" + pathToFileURL(join(missing, "route.mjs")),
    "--input-type=module",
    "-e",
    `
 import assert from "node:assert/strict";
 const run=globalThis[Symbol.for(${JSON.stringify(key)})];
 const query="x".repeat(200);
 assert.deepEqual([...run(Array(64).fill(query),query)],Array(64).fill([query,0]));
`,
  ],
  {
    env: {
      ...process.env,
      ...plan.env,
      RB_GENERATED_TRACE: file("missing.jsonl"),
    },
    encoding: "utf8",
  },
);
assert.equal(probe.status, 0, probe.stderr);
const state = json(file("missing.jsonl")).editDistance;
assert.ok(
  state.unavailable && state.js === 64 && !state.native && !state.calls,
);
save(file("negative.json"), {
  pinRejections: 4,
  observationRejections: 4,
  missing: state,
});
