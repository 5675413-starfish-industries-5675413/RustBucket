// Additional application-specific checks on the exact TypeDoc grammar and receipt.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { emit, plan } from "../../distribution/implement/algorithms.mjs";
import { rewrite } from "../../distribution/implement/lower.mjs";
const [app, out, pin, dir] = process.argv.slice(2);
const source = readFileSync(
  join(app, "src/lib/utils-common/string.ts"),
  "utf8",
);
const selection = ["editDistance"];
const [model] = await plan(source, selection);
const patched = rewrite(source, [model]);
assert.equal(source.split("\n").length, patched.split("\n").length);
assert.equal(rewrite(patched, [model], true), source);
assert.equal(model.caller, "getSimilarValues");
const renamed = source
  .replaceAll("editDistance", "measureWords")
  .replaceAll("getSimilarValues", "nearest")
  .replaceAll("substitutionCost", "change")
  .replace("v0[j] + 3", "v0[j] + 2");
const [variant] = await plan(renamed, ["measureWords"]);
assert.equal(variant.caller, "nearest");
assert.equal(variant.mismatch, 2);
assert.notEqual(emit(variant).rust, emit(model).rust);
const drifts = [
  ["v0[j] + 3", "v0[j] + 10"],
  ["v0[j] + 3", "v0[j] - 3"],
  ["t.length + 1", "s.length + 1"],
  ["editDistance(compareTo, name)", "editDistance(name, compareTo)"],
  ["results.get(distance).push(name)", "results.get(distance).unshift(name)"],
  ["let lowest = Infinity", "let lowest = 20"],
  ["Math.min(deletionCost", "Math.max(deletionCost"],
  [
    "for (const name of values)",
    "for (const name of (console.log(values), values))",
  ],
];
for (const [a, b] of drifts) {
  const bad = source.replace(a, b);
  assert.notEqual(source, bad);
  await assert.rejects(plan(bad, selection));
}
mkdirSync(dir);
const evidence = join(dir, "copy");
cpSync(join(out, "evidence"), evidence, { recursive: true });
function audit(ok) {
  const result = spawnSync(
    process.execPath,
    [resolve(import.meta.dirname, "study.mjs"), "audit", evidence, pin],
    { encoding: "utf8", timeout: 15000 },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, ok ? 0 : 1, result.stderr);
}
audit(true);
const files = [
  "12",
  "257",
  "report",
  "metadata",
  "cold",
  "rollback",
  "suite",
  "baseline",
];
for (const f of files) {
  const path = join(evidence, f + ".json"),
    raw = readFileSync(path);
  writeFileSync(path, "{}");
  audit(false);
  writeFileSync(path, raw);
}
audit(true);
console.log(
  JSON.stringify({
    changedCosts: true,
    renamed: true,
    sourceRejections: drifts.length,
    tamperRejections: files.length,
  }),
);
