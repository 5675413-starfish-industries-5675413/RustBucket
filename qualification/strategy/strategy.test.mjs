import { test } from "node:test";
import assert from "node:assert/strict";
import {
  select,
  decide,
  rank,
  schedule,
} from "../../distribution/implement/strategy.mjs";
import {
  plan,
  inspectBoundaries,
  emit,
  vectors,
} from "../../distribution/implement/algorithms.mjs";
import { reference } from "../../distribution/implement/kernels.mjs";
import { rewrite } from "../../distribution/implement/lower.mjs";
const spec = {
  modes: ["original", "js", "fixed", "adaptive", "workload"],
  inputs: { train: "a".repeat(64), validate: "b".repeat(64) },
  setupNs: 1000,
  horizon: 100,
};
function data(phase, times = [100, 80, 55, 60, 48]) {
  return schedule(spec.modes, phase).map((slot) => {
    const k = spec.modes.indexOf(slot.mode);
    return {
      slot,
      output: spec.inputs[phase],
      ns: times[k],
      js: Number(k === 1),
      native: Number(k > 1),
      loads: Number(k > 1),
    };
  });
}
test("select the least costly qualified strategy, including JS and original", () => {
  for (const [values, expected] of [
    [[100, 80, 55, 60, 48], "workload"],
    [[100, 80, 53, 75, 65], "fixed"],
    [[100, 80, 70, 54, 68], "adaptive"],
    [[100, 80, 75, 73, 79], "js"],
    [[100, 95, 96, 99, 97], "original"],
  ]) {
    const rows = data("train", values);
    const locked = select(spec, rows);
    assert.equal(locked.candidate, expected);
    assert.equal(
      decide(spec, rows, data("validate", values), locked).selected,
      expected,
    );
  }
});
test("include setup payback and refuse a selection without a positive horizon", () => {
  const rows = data("train");
  const decision = select(spec, rows);
  assert.equal(decision.evidence.costs.workload.payback, 20);
  assert.equal(select({ ...spec, horizon: 19 }, rows).candidate, "original");
  assert.throws(() => select({ ...spec, horizon: 0 }, rows));
});
test("a validation veto returns to original and never picks a runner-up", () => {
  const rows = data("train"),
    locked = select(spec, rows);
  const result = decide(
    spec,
    rows,
    data("validate", [100, 65, 40, 50, 90]),
    locked,
  );
  assert.equal(result.reason, "validation-veto");
  assert.equal(result.selected, "original");
  assert.equal(result.evidence.ranking[0], "fixed");
  assert.throws(() =>
    decide(spec, rows, data("validate"), { ...locked, candidate: "fixed" }),
  );
  assert.throws(() =>
    decide(
      { ...spec, inputs: { train: "x", validate: "x" } },
      rows,
      data("validate"),
      locked,
    ),
  );
});
test("do not attribute a JS fallback to Rust", () => {
  const rows = data("train");
  for (const row of rows)
    if (row.slot.mode === "workload") row.loads = row.native = 0;
  assert.equal(select(spec, rows).candidate, "fixed");
});
test("fail on altered behavior, unmatched schedules or missing proof", () => {
  for (const mutate of [
    (r) => r.pop(),
    (r) => r.reverse(),
    (r) => (r[1].ns = 0),
    (r) => (r[4].output = "0".repeat(64)),
    (r) => (r[0].native = 1),
    (r) => (r.find((x) => x.native).loads = 0),
  ]) {
    const rows = data("train");
    mutate(rows);
    assert.throws(() => rank(spec, rows, "train"));
  }
});
test("tail and win gates include all measured pairs", () => {
  const rows = data("validate");
  const values = rows.filter((x) => x.slot.mode === "workload");
  values[0].ns = 100000;
  assert.ok(rank(spec, rows, "validate").costs.workload.eligible);
  values[1].ns = 150;
  values[2].ns = 150;
  assert.ok(!rank(spec, rows, "validate").costs.workload.eligible);
});
test("trim operation, including non-ASCII whitespace and surrogate pairs", async () => {
  for (const kind of ["trim", "trimStart", "trimEnd"]) {
    const source = "export const trimText=(s:string)=>s." + kind + "()";
    const [m] = await plan(source, ["trimText"]);
    assert.equal(m.kind, kind);
    assert.ok(!emit(m).rust.includes("$TRIM"));
    assert.equal(rewrite(rewrite(source, [m]), [m], true), source);
    for (const { input, expected } of vectors(m))
      assert.equal(expected.value, input.text[kind]());
  }
  for (const expr of [
    "s.trim(1)",
    "s.trimLeft()",
    "s?.trim()",
    "s[\u0022trim\u0022]()",
    "s.toLowerCase().trim()",
  ]) {
    const result = await inspectBoundaries(
      "export const f=(s:string)=>" + expr,
    );
    assert.deepEqual(result.candidates, []);
  }
});
test("dedent preserves the ECMAScript blank line and CR semantics", () => {
  for (const [text, want] of [
    ["   x\r\n   y\n", "x\ny"],
    ["  x\n \n  y", "  x\n \n  y"],
    ["  x\n\n  y", "x\n\ny"],
    ["\r\n", ""],
    ["\u3000🍊\r", "🍊\r"],
  ])
    assert.equal(reference({ kind: "dedent" }, { text }).value, want);
});
