import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compare,
  propose,
  qualify,
  continuity,
  validateRecipe,
} from "../../distribution/orchestration.mjs";
import { optimized, split, merge } from "./helpers.mjs";
const recipe = JSON.parse(
  readFileSync(join(import.meta.dirname, "recipe.json")),
);
const scan = {
  sources: { [recipe.source]: "a".repeat(64) },
  candidates: [{ file: recipe.source, name: recipe.symbol }],
};
const target = {
  id: "first",
  name: recipe.target.name,
  file: recipe.target.file,
  reasons: [],
};
const other = { ...target, id: "second", name: "second" };
const base = {
  stage: "baseline",
  passes: 10,
  pending: 2,
  failures: 0,
  checks: 4,
  files: "a".repeat(64),
  titles: "b".repeat(64),
  observations: "c".repeat(64),
  nativeCalls: 0,
};
const candidate = {
  ...base,
  stage: "adoption",
  nativeCalls: 1,
  rollback: "verified",
};
test("block traversal and missing controls", () => {
  assert.ok(validateRecipe(recipe).includes("component.rs"));
  for (const file of ["../a", "/absolute", "a/../../bad"])
    assert.throws(() => validateRecipe({ ...recipe, source: file }));
  assert.throws(() =>
    validateRecipe({
      ...recipe,
      target: { ...recipe.target, optimized: false },
    }),
  );
});
test("ranking skips ineligible frames and retains alternatives", () => {
  const p = propose(recipe, scan, {
    ranked: [{ ...other, reasons: ["host-api"] }, target, other],
  });
  assert.equal(p.candidate.id, target.id);
  assert.deepEqual(p.alternatives, ["second"]);
});
test("reject stale or ambiguous handoff", () => {
  assert.throws(() => propose(recipe, scan, { ranked: [other, target] }));
  assert.throws(() =>
    propose(
      recipe,
      { ...scan, candidates: [...scan.candidates, ...scan.candidates] },
      { ranked: [target] },
    ),
  );
});
test("enforce source, workload and power continuity", () => {
  const blind = {
    scan,
    config: { targets: [], expected: 2 },
    host: { arch: "arm64" },
    power: "Battery",
  };
  const reviewed = {
    ...blind,
    config: { ...blind.config, targets: [recipe.target] },
    scan: { sources: { ...scan.sources, "generated/index.mjs": "x" } },
  };
  continuity(recipe, blind, reviewed);
  for (const patch of [
    { power: "AC" },
    { host: {} },
    { scan: { sources: {} } },
    { config: { ...reviewed.config, expected: 3 } },
  ])
    assert.throws(() => continuity(recipe, blind, { ...reviewed, ...patch }));
});
test("reject green suites with missing dispatch or rollback", () => {
  compare(base, candidate, "adoption");
  for (const patch of [
    { nativeCalls: 0 },
    { rollback: null },
    { failures: 1 },
    { passes: 9 },
    { pending: 3 },
    { titles: base.files },
    { observations: base.files },
    { files: base.titles },
    { checks: 0 },
  ])
    assert.throws(() => compare(base, { ...candidate, ...patch }, "adoption"));
  assert.throws(() =>
    compare(base, { ...candidate, stage: "rollback" }, "rollback"),
  );
});
test("attempt cleanup even when activation fails", () => {
  const log = [];
  assert.throws(
    () =>
      qualify((stage) => {
        log.push(stage);
        if (stage === "adoption") throw Error("rejected");
      }),
    /rejected/,
  );
  assert.deepEqual(log, ["adoption", "rollback"]);
});
test("failed restoration blocks success", () => {
  assert.throws(
    () =>
      qualify((stage) => {
        if (stage === "rollback") throw Error("restore failed");
        return candidate;
      }),
    /restore failed/,
  );
});
test("weighted ASCII metric retains order, ties, and chunk remainder", () => {
  const data = {
    query: "a",
    values: ["A", "a", "", "b", "a", "aA", "aa", "a".repeat(256)],
  };
  const expected = { scores: [1, 0, 1, 2, 0, 1, 1, 255] };
  for (const width of [1, 3, 64])
    assert.deepEqual(merge(split(data, width).map(optimized)), expected);
});
