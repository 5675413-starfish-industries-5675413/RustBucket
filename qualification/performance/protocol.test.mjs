import { test } from "node:test";
import assert from "node:assert/strict";
import {
  protocol,
  order,
  expected,
  fixture,
  analyze,
  queries,
  expectedCalls,
} from "./protocol.mjs";

function trial(variants = ["original", "native", "planned", "batch"]) {
  const rounds = Array.from({ length: protocol.rounds }, (_, i) =>
    order(variants, i).map((variant) => {
      const ms = Array(protocol.samples).fill(
        { original: 5, native: 10, planned: 2, batch: 3 }[variant],
      );
      const metrics = Object.fromEntries(
        Object.keys(queries).map((q) => [
          q,
          {
            ms: [...ms],
            turnMs: ms,
            cpuUs: ms,
            rssBytes: ms,
            batches: variant === "batch" && q !== "all" ? 42 : 0,
          },
        ]),
      );
      return {
        variant,
        hashes: { ...expected },
        fixture,
        metrics,
        calls: expectedCalls(variant),
      };
    }),
  );
  return { protocol, variants, fixture, rounds };
}
test("beating the original alone is insufficient", () => {
  const result = analyze(trial());
  assert.equal(result.summary.text.batch.pairs.original.median, 0.6);
  assert.equal(result.summary.text.batch.pairs.planned.median, 1.5);
  assert.equal(result.decision, "retain-typescript");
  assert.equal(result.regressions.length, 4);
});
test("even favorable metrics only warrant further testing", () => {
  const raw = trial(["original", "native"]);
  for (const round of raw.rounds)
    for (const m of Object.values(
      round.find((r) => r.variant === "native").metrics,
    ))
      m.ms.fill(1);
  assert.equal(analyze(raw).decision, "investigate-end-to-end");
  for (const round of raw.rounds)
    round.find((r) => r.variant === "native").metrics.text.ms[0] = 15;
  assert.equal(analyze(raw).decision, "retain-typescript");
});
for (const [name, change] of Object.entries({
  order: (r) => r.rounds[0].reverse(),
  missing: (r) => r.rounds.pop(),
  fixture: (r) => (r.rounds[0][1].fixture = "changed"),
  hash: (r) => (r.rounds[0][0].hashes.text = "changed"),
  sample: (r) => r.rounds[0][0].metrics.all.ms.pop(),
  latency: (r) => (r.rounds[0][0].metrics.range.ms[0] = NaN),
  batches: (r) =>
    (r.rounds[0].find((x) => x.variant === "batch").metrics.range.batches = 0),
  dispatch: (r) => (r.rounds[0][1].calls = 0),
})) {
  test("rejects bad " + name, () => {
    const r = trial();
    change(r);
    assert.throws(() => analyze(r));
  });
}
