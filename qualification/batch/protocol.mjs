import assert from "node:assert/strict";
import { arms, workloads } from "./measure.mjs";
export const protocol = {
  schema: "rustbucket/cli-batches-v1",
  arms,
  workloads,
  blocks: 20,
  threshold: 0.9,
  wins: 17,
  tail: 1.05,
};
export function schedule() {
  const slots = [],
    jobs = Object.keys(workloads);
  for (let block = -1; block < protocol.blocks; block++) {
    const j = block < 0 ? 0 : block;
    const order = [0, 1, 4, 2, 3].map((i) => arms[(i + j) % 5]);
    if (j % 10 >= 5) order.reverse();
    for (let k = 0; k < jobs.length; k++)
      for (const arm of order)
        slots.push({ block, job: jobs[(j + k) % 4], arm });
  }
  return slots;
}
export function check(row, slot, power) {
  assert.deepEqual(row.slot, slot);
  assert.equal(row.before, power);
  assert.equal(row.after, power);
  assert.ok(Number.isSafeInteger(row.ns) && row.ns > 0);
  const { arm, job } = slot;
  assert.equal(row.status, job === "typo" ? 1 : 0);
  assert.match(row.stdout, /^[a-f0-9]{64}$/);
  assert.match(row.stderr, /^[a-f0-9]{64}$/);
  if (job === "typo") assert.equal(row.render, null);
  else {
    assert.equal(row.render.pages, 4);
    assert.ok(row.render.files > 4);
    assert.ok(row.render.stamp >= row.start && row.render.stamp <= row.end);
    assert.match(row.render.digest, /^[a-f0-9]{64}$/);
  }
  if (["original", "rollback"].includes(arm)) assert.deepEqual(row.trace, []);
  else {
    assert.equal(row.trace.length, 2);
    const sum = (k) => row.trace.reduce((n, s) => n + s[k], 0);
    for (const t of row.trace) {
      assert.equal(t.mode, arm);
      assert.equal(t.unavailable, false);
      assert.equal(t.disabled, false);
      for (const k of ["loads", "calls", "native", "js", "work", "fallback"])
        assert.ok(Number.isSafeInteger(t[k]) && t[k] >= 0);
      assert.ok(t.loads <= 1);
    }
    assert.equal(sum("fallback"), 0);
    const count = job === "typo" ? 222 : 491 * workloads[job];
    const native =
      arm === "scalar" ||
      arm === "eager" ||
      (arm === "auto" && ["repair", "sparse"].includes(job));
    assert.equal(sum("loads"), native ? (arm === "auto" ? 1 : 2) : 0);
    assert.equal(sum("native"), native ? count : 0);
    assert.equal(sum("js"), native ? 0 : count);
    assert.equal(
      sum("calls"),
      native
        ? arm === "scalar"
          ? count
          : job === "typo"
            ? 4
            : workloads[job] * 8
        : 0,
    );
  }
  return [row.status, row.stdout, row.stderr, row.render?.digest ?? null];
}
const sorted = (xs) => xs.toSorted((a, b) => a - b);
const median = (xs) => {
  const v = sorted(xs);
  return (v[9] + v[10]) / 2;
};
const p95 = (xs) => sorted(xs)[18];
export function analyze(meta, rows) {
  assert.deepEqual(meta.protocol, protocol);
  assert.ok(!meta.host.ci && ["AC", "Battery"].includes(meta.power));
  const slots = schedule(),
    refs = {},
    results = {};
  assert.equal(rows.length, slots.length);
  for (const [i, r] of rows.entries()) {
    const observation = check(r, slots[i], meta.power),
      job = slots[i].job;
    refs[job] ??= observation;
    assert.deepEqual(observation, refs[job], "output drift");
  }
  for (const job of Object.keys(workloads)) {
    const timings = Object.fromEntries(
      arms.map((arm) => [
        arm,
        rows
          .filter(
            (r) =>
              r.slot.block >= 0 && r.slot.job === job && r.slot.arm === arm,
          )
          .map((r) => r.ns / 1e6),
      ]),
    );
    const comparisons = {};
    for (const arm of arms) {
      const values = timings[arm];
      assert.equal(values.length, 20);
      const ratio = median(timings.auto.map((t, i) => t / values[i]));
      const wins = timings.auto.filter((t, i) => t < values[i]).length;
      const tail = p95(timings.auto) / p95(values);
      comparisons[arm] = {
        medianMs: median(values),
        p95Ms: p95(values),
        ratio,
        wins,
        tail,
        pass:
          ratio <= protocol.threshold &&
          wins >= protocol.wins &&
          tail <= protocol.tail,
      };
    }
    results[job] = {
      comparisons,
      benefit: comparisons.original.pass && comparisons.js.pass,
    };
  }
  const qualified = Object.keys(results).filter((k) => results[k].benefit);
  return {
    results,
    qualified,
    decision:
      qualified.length === Object.keys(workloads).length
        ? "review-pilot"
        : qualified.length
          ? "workload-specific-only"
          : "retain-typescript",
  };
}
