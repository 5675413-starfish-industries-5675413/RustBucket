import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { readFileSync, realpathSync } from "node:fs";
import { json, save } from "../implementation/common.mjs";
import { digest } from "../../distribution/implement/profile.mjs";
import { preflight } from "../../distribution/implement/controls.mjs";
import { workflowReport } from "../../distribution/implement/capture.mjs";
import { inspectHost } from "./host.mjs";
import workloads from "./workloads.json" with { type: "json" };

const [mode, dir, archives, target, flag] = process.argv.slice(2);
const controlled = mode === "controlled";
assert.ok(
  (controlled && flag === "--dedicated" && process.argv.length === 7) ||
    (mode === "rehearse" && process.argv.length === 5),
  "study.mjs rehearse ROOT ARCHIVES | controlled ROOT ARCHIVES APPROVED_TARGET --dedicated",
);
process.umask(0o077);
const before = controlled ? inspectHost() : preflight();
if (controlled) {
  assert.deepEqual(
    before.issues,
    [],
    "host rejected: " + before.issues.join(", "),
  );
  assert.equal(before.reading.target, target, "approved target mismatch");
}
const root = realpathSync(dir);
assert.deepEqual(json(join(root, "prepared.json")), workloads);
const tools = {};
for (const [cmd, expected] of [
  ["node", "v26.13.1"],
  ["npm", "11.20.0"],
  ["rustc", "rustc 1.100.0"],
  ["cargo", "cargo 1.100.0"],
  ["python3", "Python 3."],
]) {
  const v = execFileSync(cmd, ["--version"], {
    encoding: "utf8",
    timeout: 10000,
  }).trim();
  assert.ok(
    v === expected ||
      v.startsWith(expected + " (") ||
      (cmd === "python3" && /^Python 3\.(1[1-9])\./.test(v)),
    cmd + " version mismatch",
  );
  tools[cmd] = v;
}
for (const [key, w] of Object.entries(workloads)) {
  const bin = join(root, "pnpm-" + w.pnpm, "node_modules/.bin");
  assert.equal(
    execFileSync(join(bin, "pnpm"), ["--version"], { encoding: "utf8" }).trim(),
    w.pnpm,
  );
  process.env[key === "sql" ? "SQL_BIN" : "DOC_BIN"] = bin;
  assert.equal(digest(readFileSync(join(archives, key + ".tgz"))), w.archive);
}
const study = {
  schema: "rustbucket/study-v1",
  mode,
  before,
  tools,
  receipts: {},
};
save(join(root, "start.json"), { mode, before, tools });
for (const [key, w] of Object.entries(workloads)) {
  const adapter = resolve(import.meta.dirname, "../strategy", key + ".mjs");
  const out = join(root, key);
  const args = [adapter, root, out];
  const cmd = controlled
    ? ["qualify-controlled", ...args, target, flag]
    : ["qualify", ...args];
  const summary = JSON.parse(
    execFileSync(
      process.execPath,
      [
        resolve(import.meta.dirname, "../../distribution/implement/cli.mjs"),
        ...cmd,
      ],
      { stdio: ["ignore", "pipe", 2] },
    ),
  );
  save(out + ".json", summary);
  const r = workflowReport(join(out, "evidence.json"), summary.pin);
  assert.deepEqual(r.machine, before.machine);
  assert.equal(r.adapter, digest(readFileSync(adapter)));
  assert.equal(r.controls.target, controlled ? target : null);
  assert.deepEqual(r.tests.original, w.tests);
  assert.deepEqual(
    Object.fromEntries(r.jobs.map((j) => [j.spec.id, j.spec.inputs])),
    w.inputs,
  );
  study.receipts[key] = summary.pin;
}
study.after = controlled ? inspectHost() : preflight();
assert.equal(study.after.reading.target, before.reading.target);
if (controlled) {
  assert.deepEqual(study.after.issues, []);
  assert.deepEqual(study.after.tools, before.tools);
}
study.independent = JSON.parse(
  execFileSync(
    "python3",
    [
      resolve(import.meta.dirname, "../strategy/check.py"),
      root,
      resolve(archives),
    ],
    { stdio: ["ignore", "pipe", 2] },
  ),
);
const pin = save(join(root, "study.json"), study);
console.log(JSON.stringify({ pin, mode, receipts: study.receipts }));
