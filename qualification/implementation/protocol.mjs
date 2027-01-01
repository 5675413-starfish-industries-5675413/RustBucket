import assert from "node:assert/strict";
import { hash } from "../../distribution/decision/protocol.mjs";
export const arms = ["original", "off", "generated", "scorer"];
export const jobs = ["api", "include", "typo"];
export const protocol = {
  schema: "rustbucket/typedoc-cli-v1",
  blocks: 12,
  warmupBlocks: 1,
  arms,
  jobs,
  threshold: 0.9,
  wins: 10,
  tailLimit: 1.05,
  entry: "src/lib/index.ts",
  include: "src/test/converter2/behavior/includeTag/includeTag.ts",
  option: "--entryPints",
  pages: { api: 288, include: 8 },
};
export function schedule() {
  const order = [];
  for (let b = -1; b < protocol.blocks; b++) {
    for (let w = 0; w < jobs.length; w++) {
      const job = jobs[(w + b + jobs.length) % jobs.length];
      for (const i of [0, 1, 3, 2])
        order.push({ block: b, job, arm: arms[(i + b + 4) % 4] });
    }
  }
  return order;
}
export function tree(files) {
  return hash(
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}
function median(xs) {
  const x = xs.toSorted((a, b) => a - b);
  return (x[5] + x[6]) / 2;
}
export function analyze(meta, runs) {
  assert.deepEqual(meta.protocol, protocol);
  assert.equal(runs.length, schedule().length);
  const references = {},
    counts = {};
  for (const [i, slot] of schedule().entries()) {
    const r = runs[i];
    const { arm, job } = slot;
    assert.deepEqual(r.slot, slot);
    assert.ok(r.before === meta.power && r.after === meta.power);
    assert.ok(Number.isSafeInteger(r.ns) && r.ns > 0);
    assert.equal(r.status, job === "typo" ? 1 : 0);
    assert.match(r.stdout, /^[a-f0-9]{64}$/);
    assert.match(r.stderr, /^[a-f0-9]{64}$/);
    if (job === "typo") assert.equal(r.render, null);
    else {
      assert.equal(r.render.pages, protocol.pages[job]);
      assert.ok(r.render.files > r.render.pages);
      assert.ok(r.start <= r.render.lastmod && r.render.lastmod <= r.end);
    }
    const observation = [r.stdout, r.stderr, r.render?.digest];
    references[job] ??= observation;
    assert.deepEqual(
      observation,
      references[job],
      "behavior drift " + job + " " + arm,
    );
    if (arm === "generated") {
      assert.equal(r.trace.length, 2);
      for (const name of ["escapeHtml", "escapeRegExp"]) {
        const n = r.trace.reduce((sum, t) => sum + t[name].calls, 0);
        assert.ok(r.trace.every((t) => t[name].fallback === 0));
        if (
          (name === "escapeHtml" && job !== "typo") ||
          (name === "escapeRegExp" && job === "include")
        )
          assert.ok(n > 0, "missing generated calls");
        counts[job] ??= {};
        counts[job][name] ??= n;
        assert.equal(n, counts[job][name]);
      }
    } else if (arm === "scorer") {
      if (job === "typo")
        assert.ok(r.trace.some((t) => t.owner === "rust" && t.batches === 4));
      assert.ok(r.trace.every((t) => t.owner === "rust" && !t.fallback));
    } else assert.deepEqual(r.trace, []);
  }
  const workloads = {};
  for (const job of jobs) {
    const pairs = Object.fromEntries(
      arms.map((arm) => [
        arm,
        runs
          .filter(
            (r) =>
              r.slot.block >= 0 && r.slot.arm === arm && r.slot.job === job,
          )
          .map((r) => r.ns / 1e6),
      ]),
    );
    workloads[job] = Object.fromEntries(
      arms.map((arm) => {
        const v = pairs[arm],
          base = pairs.original;
        assert.equal(v.length, 12);
        const ratio = median(v.map((t, i) => t / base[i])),
          wins = v.filter((t, i) => t < base[i]).length;
        const tail = Math.max(...v) / Math.max(...base);
        return [
          arm,
          {
            medianMs: median(v),
            ratio,
            wins,
            tail,
            pass:
              ratio <= protocol.threshold &&
              wins >= protocol.wins &&
              tail <= protocol.tailLimit,
          },
        ];
      }),
    );
  }
  const pilot = arms.filter(
    (a) =>
      ["generated", "scorer"].includes(a) &&
      jobs.every((j) => workloads[j][a].pass),
  );
  return {
    workloads,
    counts,
    decision: pilot.length ? "review-pilot" : "retain-typescript",
    pilot,
  };
}
