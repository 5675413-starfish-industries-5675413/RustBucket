import assert from "node:assert/strict";
import { cpus, release } from "node:os";
import { createHash } from "node:crypto";
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export function host() {
  const cores = cpus();
  return [
    process.platform,
    process.arch,
    release(),
    cores[0].model,
    cores.length,
    process.version,
    process.versions.v8,
  ];
}
export function grid(kind) {
  if (kind === "distance")
    return [16, 48, 96, 160, 224, 256].map((n) => 64 * n * n);
  if (kind === "numeric") return [32, 256, 1024, 4096, 16384, 65536];
  assert.ok(
    ["text", "line", "dedent", "trim", "trimStart", "trimEnd"].includes(kind),
  );
  return [32, 1024, 16384, 131072, 524288, 1048576];
}
export const repeats = 6;
export function analyze(kind, rows) {
  const sizes = grid(kind);
  assert.equal(rows.length, sizes.length * repeats * 2);
  const seen = new Set();
  let i = 0;
  const summary = {};
  let threshold = null;
  for (const phase of ["train", "holdout"]) {
    const bins = [];
    for (const size of sizes) {
      const ratios = [];
      for (let pair = 0; pair < repeats; pair++) {
        const r = rows[i++];
        assert.deepEqual(
          [r.phase, r.size, r.pair, r.first],
          [phase, size, pair, pair % 2 ? "native" : "control"],
        );
        for (const value of [r.input, r.controlHash, r.nativeHash])
          assert.match(value, /^[a-f0-9]{64}$/);
        assert.equal(r.nativeHash, r.controlHash, "different outputs");
        assert.ok(!seen.has(r.input), "repeated input");
        seen.add(r.input);
        assert.equal(r.calls, kind === "numeric" ? Math.ceil(size / 1024) : 1);
        for (const ns of [r.native, r.control])
          assert.ok(Number.isSafeInteger(ns) && ns > 0);
        ratios.push(r.native / r.control);
      }
      ratios.sort((a, b) => a - b);
      const median = (ratios[2] + ratios[3]) / 2,
        wins = ratios.filter((x) => x < 1).length;
      bins.push({
        size,
        median,
        wins,
        pass: median <= 0.9 && wins >= 5 && ratios.at(-1) <= 1.15,
      });
    }
    summary[phase] = bins;
    // Require two or more adjacent winning buckets through the upper limit.
    // Held-out data can veto this selection but can never tune it.
    if (phase === "train") {
      const start = bins.findLastIndex((b) => !b.pass) + 1;
      if (start <= bins.length - 2) threshold = sizes[start];
      summary.proposed = threshold;
    } else if (
      threshold !== null &&
      bins.some((b) => b.size >= threshold && !b.pass)
    )
      threshold = null;
  }
  return { ...summary, threshold, maximum: sizes.at(-1) };
}
export function audit(profile) {
  assert.equal(profile.schema, "rustbucket/activation-v1");
  for (const pin of [profile.candidate, profile.verified])
    assert.match(pin, /^[a-f0-9]{64}$/);
  assert.ok(
    Array.isArray(profile.entries) &&
      profile.entries.length > 0 &&
      profile.entries.length <= 16,
  );
  const rules = new Map();
  for (const { name, kind, rows, rule } of profile.entries) {
    assert.match(name, /^[a-z][A-Za-z0-9]{0,63}$/);
    assert.ok(!rules.has(name));
    assert.deepEqual(rule, analyze(kind, rows), "threshold drift");
    rules.set(name, rule);
  }
  return rules;
}
export function activate(profile, candidate, verified, models) {
  assert.deepEqual(profile.host, host(), "calibration host changed");
  assert.equal(profile.candidate, candidate);
  assert.equal(profile.verified, verified);
  assert.deepEqual(
    profile.entries.map(({ name, kind }) => [name, kind]),
    models.map((m) => [m.name, m.kind]),
  );
  return audit(profile);
}
export const permits = (rule, work) =>
  rule.threshold !== null && work >= rule.threshold && work <= rule.maximum;
// Bound the history by batch count, not process lifetime. Sparse batches break a streak.
export function windowFor(rule) {
  const ring = new Float64Array(32);
  let position = 0,
    sum = 0;
  function reset() {
    ring.fill(0);
    position = 0;
    sum = 0;
  }
  function score(queryLength, count, cells) {
    if (
      rule.threshold === null ||
      count < 16 ||
      count > 64 ||
      queryLength < 16 ||
      cells < 16 * queryLength * count ||
      cells > rule.maximum
    ) {
      reset();
      return false;
    }
    sum += cells - ring[position];
    ring[position] = cells;
    position = (position + 1) % ring.length;
    return sum >= rule.threshold;
  }
  return { reset, score };
}
