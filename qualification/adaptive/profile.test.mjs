import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activate,
  analyze,
  grid,
  host,
  digest,
  permits,
} from "../../distribution/implement/profile.mjs";
import {
  inspectBoundaries,
  emit,
  plan,
  vectors,
} from "../../distribution/implement/algorithms.mjs";
import { rewrite } from "../../distribution/implement/lower.mjs";
const source = String.raw`export const ws=(t:string)=>t.replace(/\s+/gu," ");
export const line=(s:string):boolean=>/\n/.test(s);`;
test("inspect and reverse expression-bodied exports without executing them", async () => {
  const review = await inspectBoundaries(source);
  assert.deepEqual(
    review.candidates.map((x) => [x.name, x.kind, x.minimum]),
    [
      ["ws", "text", null],
      ["line", "line", null],
    ],
  );
  const models = await plan(source, ["ws", "line"]);
  assert.equal(rewrite(rewrite(source, models), models, true), source);
  for (const model of models) {
    assert.match(emit(model).rust, /pub fn run/);
    const cases = vectors(model);
    assert.equal(cases.length, 134);
    for (const { input, expected } of cases)
      assert.equal(
        expected.value,
        model.kind === "line"
          ? input.text.includes("\n")
          : input.text.replace(/\s+/gu, " "),
      );
  }
});
test("refuse regex, parameter, flag and replacement drift", async () => {
  for (const body of [
    's.replace(/ /g," ")',
    's.replace(/\\s+/," ")',
    's.replace(/\\s+/g,"")',
    "s.replace(/\\s+/g,external)",
    's.replace(/\\s+/g," ").trim()',
    "/\\n/g.test(s)",
    "/\\r/.test(s)",
    "/\\n/.test(other)",
    's?.replace(/\\s+/g," ")',
  ]) {
    await assert.rejects(plan("export const bad=(s:string)=>" + body, ["bad"]));
  }
  for (const v of ["const globalThis={};", "const Math={};"])
    await assert.rejects(plan(v + source, ["ws"]));
});
const id = digest("id");
function samples() {
  return ["train", "holdout"].flatMap((phase) =>
    grid("distance").flatMap((size, i) =>
      Array.from({ length: 6 }, (_, pair) => ({
        phase,
        size,
        pair,
        first: pair % 2 ? "native" : "control",
        calls: 1,
        input: digest(JSON.stringify([phase, size, pair])),
        nativeHash: id,
        controlHash: id,
        native: i >= 3 ? 70 : 110,
        control: 100,
      })),
    ),
  );
}
test("accept only a sustained winning suffix and gate each batch separately", () => {
  const rows = samples(),
    rule = analyze("distance", rows);
  assert.equal(rule.threshold, 1638400);
  assert.equal(permits(rule, rule.threshold - 1), false);
  assert.equal(permits(rule, rule.threshold), true);
  assert.equal(permits(rule, rule.maximum), true);
  assert.equal(permits(rule, rule.maximum + 1), false);
  rows[29].native = 130;
  assert.equal(analyze("distance", rows).threshold, null);
});
test("held-out regression vetoes a threshold, never raises it", () => {
  const rows = samples();
  rows[54].native = 130;
  const rule = analyze("distance", rows);
  assert.equal(rule.proposed, 1638400);
  assert.equal(rule.threshold, null);
  assert.ok(!permits(rule, rule.maximum));
});
test("reject missing, duplicated, invalid, mismatched and reordered measurements", () => {
  for (const change of [
    (r) => r.pop(),
    (r) => r.reverse(),
    (r) => (r[0].calls = 0),
    (r) => (r[0].control = 0),
    (r) => (r[0].nativeHash = digest("different")),
    (r) => (r[1].input = r[0].input),
    (r) => (r[0].native = Infinity),
  ]) {
    const rows = samples();
    change(rows);
    assert.throws(() => analyze("distance", rows));
  }
});
test("replay requires exact candidate, runtime, model, binary receipt and decision", () => {
  const rows = samples(),
    model = { name: "score", kind: "distance" };
  const profile = {
    schema: "rustbucket/activation-v1",
    candidate: id,
    verified: id,
    entries: [{ ...model, rows, rule: analyze("distance", rows) }],
    host: host(),
  };
  const check = (p) => activate(p, id, id, [model]);
  assert.equal(check(profile).get("score").threshold, 1638400);
  for (const key of ["candidate", "verified", "host", "entries"])
    assert.throws(() => check({ ...profile, [key]: [] }));
  profile.entries[0].rule.threshold = 1;
  assert.throws(() => check(profile));
});
test("numeric cost is measured once per array with bounded native chunks", () => {
  const rows = samples();
  for (const [i, row] of rows.entries()) {
    row.size = grid("numeric")[Math.floor(i / 6) % 6];
    row.calls = Math.ceil(row.size / 1024);
  }
  assert.equal(analyze("numeric", rows).threshold, 4096);
  rows.at(-1).calls = 1;
  assert.throws(() => analyze("numeric", rows));
});
