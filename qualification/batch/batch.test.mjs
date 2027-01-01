import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  inspectBoundaries,
  plan,
  emit,
  vectors,
} from "../../distribution/implement/algorithms.mjs";
import { reference } from "../../distribution/implement/kernels.mjs";
import { rewrite } from "../../distribution/implement/lower.mjs";
import { schedule, analyze, protocol } from "./protocol.mjs";
import { arms, workloads } from "./measure.mjs";
const source = readFileSync(new URL("numeric.ts", import.meta.url), "utf8");
const names = ["energy", "deviations"];
test("group pure map pipelines and choose one ordered reduction", async () => {
  const models = await plan(source, names);
  const review = await inspectBoundaries(source);
  assert.deepEqual(review.candidates[1].stages, ["map", "map", "ordered sum"]);
  const patched = rewrite(source, models);
  assert.equal(rewrite(patched, models, true), source);
  assert.equal(patched.split("\n").length, source.split("\n").length);
  for (const m of models) {
    const { rust } = emit(m);
    assert.equal(rust.match(/for x in input.values/g).length, 1);
    assert.deepEqual(vectors(m), vectors(m));
    const values = [0, -1, 22, 42];
    const expected = m.reduce
      ? { total: values.reduce((a, b) => a + (b - 40) ** 2, 0) }
      : { values: values.map((x) => Math.abs(x - 40)) };
    assert.deepEqual(reference(m, { values, seed: 0 }), expected);
  }
});
test("reject arbitrary computations and side effects", async () => {
  for (const body of [
    "map(x=>Math.random())",
    "map(x=>x/0)",
    "map(x=>x**2)",
    "map(x=>x+outer)",
    "map((x,i)=>x+i)",
    "reduce((a,b)=>b+a,0)",
    "reduce((a,b)=>a+b,1)",
    "map(x=>x++ )",
    "map(x=>Math.sqrt(x))",
    "filter(x=>x)",
    "map(async x=>x)",
    "map(x=>x.toString())",
  ]) {
    await assert.rejects(
      plan("export function f(a:number[]){return a." + body + "}", ["f"]),
    );
  }
  for (const bad of [
    "const Math={abs:(x:number)=>5};",
    "import {q as Math} from 'other';",
    "eval('x');",
  ])
    await assert.rejects(plan(bad + source, names));
  await assert.rejects(
    plan(source.replace("number[]", "number[], z:number"), names),
  );
});
test("preserve ordered sum across chunks and signed zero in reference", async () => {
  const [m] = await plan(
    "export function f(a:number[]){return a.map(x=>-x).reduce((a,b)=>a+b,0)}",
    ["f"],
  );
  const x = reference(m, { values: [-1e6, 1e6, -1e-14], seed: 0 });
  assert.equal(x.total, 1e-14);
  assert.equal(
    reference(m, {
      seed: reference(m, { seed: 0, values: [-1e6] }).total,
      values: [1e6, -1e-14],
    }).total,
    x.total,
  );
  const [neg] = await plan(
    "export function f(a:number[]){return a.map(x=>-x)}",
    ["f"],
  );
  assert.deepEqual(reference(neg, { values: [0, -0] }).values, [-0, 0]);
});
test("unsupported exports are visible without executing source", async () => {
  const result = await inspectBoundaries(
    source + '\nthrow Error("never"); export function other(){return 1}',
  );
  assert.equal(result.candidates.length, 2);
  assert.equal(result.skipped[0].name, "other");
});
test("balance each position and directed adjacent pair", () => {
  for (const job of Object.keys(workloads)) {
    const counts = new Map();
    for (let i = 0; i < 20; i++) {
      const order = schedule()
        .filter((t) => t.job === job && t.block === i)
        .map((t) => t.arm);
      assert.deepEqual(order.toSorted(), arms.toSorted());
      for (const [j, a] of order.entries()) {
        for (const key of [a + j, ...(j ? [a + "-" + order[j - 1]] : [])])
          counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    assert.equal(counts.size, 45);
    assert.ok([...counts.values()].every((x) => x === 4));
  }
});
function samples() {
  return schedule().map((slot) => {
    const { job, arm } = slot,
      typo = job === "typo";
    const n = typo ? 222 : 491 * workloads[job],
      native =
        arm === "scalar" || arm === "eager" || (arm === "auto" && n >= 491);
    const t = {
      mode: arm,
      loads: native ? 1 : 0,
      calls: 0,
      native: 0,
      js: 0,
      fallback: 0,
      disabled: false,
      unavailable: false,
      work: 0,
    };
    const worker = {
      ...t,
      native: native ? n : 0,
      js: native ? 0 : n,
      calls: native
        ? arm === "scalar"
          ? n
          : typo
            ? 4
            : 8 * workloads[job]
        : 0,
    };
    return {
      slot,
      trace:
        arm === "original"
          ? []
          : [worker, { ...t, loads: arm === "auto" ? 0 : t.loads }],
      ns: arm === "auto" && job === "repair" ? 700 : 1000,
      start: 0,
      end: 5,
      status: typo ? 1 : 0,
      stdout: "a".repeat(64),
      stderr: "b".repeat(64),
      before: "AC",
      after: "AC",
      render: typo
        ? null
        : { pages: 4, files: 10, stamp: 2, digest: "c".repeat(64) },
    };
  });
}
test("require both controls, reject missing load proof, changed outputs and drift", () => {
  const run = (rows) =>
    analyze({ protocol, power: "AC", host: { ci: false } }, rows);
  assert.deepEqual(run(samples()).qualified, ["repair"]);
  const tied = samples();
  for (const r of tied) if (r.slot.arm === "js") r.ns = 700;
  assert.deepEqual(run(tied).qualified, []);
  for (const change of [
    (r) => (r.before = "Battery"),
    (r) => r.trace[0].loads++,
    (r) => r.trace[0].calls++,
    (r) => (r.render.digest = "a".repeat(64)),
    (r) => r.trace[0].fallback++,
  ]) {
    const rows = samples();
    change(rows.find((t) => t.slot.job === "repair" && t.slot.arm === "auto"));
    assert.throws(() => run(rows));
  }
  assert.throws(() => run(samples().slice(1)));
});
