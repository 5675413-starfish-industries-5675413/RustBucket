import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const hash = (data) => createHash("sha256").update(data).digest("hex");
export const queries = {
  all: {},
  equal: { views: { eq: 5 } },
  range: { views: { gte: 50, lt: 80 } },
  text: { title: { contains: "CAFÉ" } },
  nested: {
    or: [{ author: { name: { eq: "Sam" } } }, { views: { gte: 20 } }],
    title: { ne: "Notes" },
  },
};
export const protocol = {
  schema: "rustbucket/filter-profile-v1",
  rows: 10000,
  rounds: 8,
  warmups: 4,
  samples: 10,
  queries,
  // Screening only. A faster synchronous filter alone cannot authorize adoption.
  screen:
    "lower paired median and p95 time on every nonempty query vs each TS control",
};
export function dataset() {
  return Array.from({ length: protocol.rows }, (_, i) => ({
    id: String(i),
    views: (i * 17) % 100,
    title: ["Notes", "Café", "Rust", "tea"][i % 4],
    author: { name: ["Sam", "Kim", "Pat"][i % 3] },
  }));
}
// Independent oracle for the fixed workload. IDs are unique and ordered.
const select = {
  all: () => true,
  equal: (r) => r.views === 5,
  range: (r) => r.views >= 50 && r.views < 80,
  text: (r) => r.title === "Café",
  nested: (r) =>
    (r.author.name === "Sam" || r.views >= 20) && r.title !== "Notes",
};
export const digest = (rows) => hash(JSON.stringify(rows.map((x) => x.id)));
const data = dataset();
export const fixture = hash(JSON.stringify(data));
export const expected = Object.fromEntries(
  Object.entries(select).map(([q, f]) => [q, digest(data.filter(f))]),
);
export function order(variants, round) {
  // Balanced Williams design for two or four variants.
  const indices = variants.length === 2 ? [0, 1] : [0, 1, 3, 2];
  return indices.map((i) => variants[(round + i) % variants.length]);
}
const sorted = (xs) => [...xs].sort((a, b) => a - b);
function median(xs) {
  const a = sorted(xs),
    i = Math.floor(a.length / 2);
  return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2;
}
const p95 = (xs) => sorted(xs)[Math.ceil(xs.length * 0.95) - 1];
export function expectedCalls(variant) {
  const scans =
    (protocol.warmups + protocol.samples) * Object.keys(queries).length;
  return variant === "original"
    ? 0
    : variant === "native"
      ? scans * protocol.rows
      : scans;
}
export function analyze(raw) {
  assert.deepEqual(raw.protocol, protocol);
  assert.equal(raw.fixture, fixture);
  const variants = raw.variants;
  assert.deepEqual(
    variants,
    variants.length === 2
      ? ["original", "native"]
      : ["original", "native", "planned", "batch"],
  );
  assert.equal(raw.rounds.length, protocol.rounds);
  for (const [i, round] of raw.rounds.entries()) {
    assert.deepEqual(
      round.map((r) => r.variant),
      order(variants, i),
    );
    for (const run of round) {
      assert.deepEqual(run.hashes, expected);
      assert.equal(run.calls, expectedCalls(run.variant));
      assert.equal(run.fixture, fixture);
      assert.deepEqual(Object.keys(run.metrics), Object.keys(queries));
      for (const [q, m] of Object.entries(run.metrics)) {
        if (run.variant === "planned" || run.variant === "batch") {
          const batches =
            run.variant === "batch" && q !== "all"
              ? Math.ceil(protocol.rows / 4096) *
                (protocol.samples + protocol.warmups)
              : 0;
          assert.equal(m.batches, batches, "Unexpected native dispatch count");
        }
        for (const name of ["ms", "cpuUs", "turnMs", "rssBytes"]) {
          assert.equal(m[name].length, protocol.samples);
          assert.ok(
            m[name].every(
              (x) => Number.isFinite(x) && (name === "cpuUs" ? x >= 0 : x > 0),
            ),
            name,
          );
        }
      }
    }
  }
  const summary = {};
  for (const q of Object.keys(queries)) {
    const by = Object.fromEntries(
      variants.map((v) => [
        v,
        raw.rounds.map(
          (round) => round.find((r) => r.variant === v).metrics[q],
        ),
      ]),
    );
    summary[q] = {};
    for (const v of variants) {
      const series = by[v];
      const times = series.map((m) => median(m.ms));
      const pairs = {};
      for (const ref of variants.filter((x) => x !== v)) {
        const ratios = times.map((t, i) => t / median(by[ref][i].ms));
        pairs[ref] = {
          median: median(ratios),
          min: Math.min(...ratios),
          max: Math.max(...ratios),
        };
      }
      summary[q][v] = {
        medianMs: median(times),
        p95Ms: p95(series.flatMap((m) => m.ms)),
        medianCpuUs: median(series.map((m) => median(m.cpuUs))),
        p95TurnMs: p95(series.flatMap((m) => m.turnMs)),
        maxSampledRssBytes: Math.max(...series.flatMap((m) => m.rssBytes)),
        pairs,
      };
    }
  }
  const candidate = variants.at(-1);
  const regressions = [];
  for (const [q, m] of Object.entries(summary)) {
    if (q === "all") continue;
    for (const ref of variants.filter(
      (x) => x === "original" || x === "planned",
    )) {
      if (
        m[candidate].pairs[ref].median >= 1 ||
        m[candidate].p95Ms >= m[ref].p95Ms
      )
        regressions.push({ q, ref });
    }
  }
  return {
    scope: "exploratory-in-memory",
    candidate,
    decision: regressions.length
      ? "retain-typescript"
      : "investigate-end-to-end",
    regressions,
    summary,
  };
}
