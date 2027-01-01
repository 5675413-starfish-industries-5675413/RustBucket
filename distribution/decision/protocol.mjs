// This protocol is versioned independently of the server and desktop campaigns.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const hash = (value) => sha(JSON.stringify(value));
// Compare ordered lists while ignoring object property insertion order.
export const outputHash = (value) =>
  sha(
    JSON.stringify(value, (_, v) =>
      v !== null && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    ),
  );
export const rule = {
  warmups: 2,
  samples: 5,
  probes: 3,
  minimumWindowMs: 0.5,
  maxRatio: 0.9,
  winFraction: 5 / 6,
  maxTail: 1.05,
  maxCpu: 1.05,
  extraMiB: 10,
};
function keys(o, fields) {
  assert.ok(
    o && Object.getPrototypeOf(o) === Object.prototype,
    "object required",
  );
  assert.deepEqual(
    Object.keys(o).sort(),
    fields.split(" ").sort(),
    "unexpected or missing fields",
  );
}
function number(n, min, max) {
  assert.ok(Number.isSafeInteger(n) && n >= min && n <= max, "out of range");
}
function id(s) {
  assert.ok(
    typeof s === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(s),
    "invalid id",
  );
}
export function pathName(s) {
  assert.ok(
    typeof s === "string" &&
      s.length <= 240 &&
      s.split("/").every((p) => /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(p)),
    "invalid relative path",
  );
}
export function validate(plan, fixtures) {
  keys(
    plan,
    "schema component adapter sources fixtures binding widths optimized timeoutMs",
  );
  assert.equal(plan.schema, "rustbucket/decision-v1");
  id(plan.component);
  number(plan.timeoutMs, 100, 120000);
  assert.equal(typeof plan.optimized, "boolean");
  pathName(plan.adapter);
  pathName(plan.fixtures);
  assert.ok(Array.isArray(plan.sources) && plan.sources.length <= 128);
  const files = [plan.adapter, plan.fixtures, ...plan.sources];
  files.forEach(pathName);
  assert.equal(new Set(files).size, files.length);
  assert.ok(Array.isArray(plan.widths));
  if (plan.binding === null) assert.deepEqual(plan.widths, []);
  else {
    pathName(plan.binding);
    assert.equal(plan.widths[0], 1);
    number(plan.widths.length, 1, 4);
    plan.widths.forEach((n, i) =>
      number(n, i ? plan.widths[i - 1] + 1 : 1, 65536),
    );
  }
  assert.deepEqual(
    JSON.parse(JSON.stringify(fixtures)),
    fixtures,
    "nonportable fixture values",
  );
  keys(fixtures, "activation workloads");
  const { activation, workloads } = fixtures;
  assert.ok(Array.isArray(activation) && Array.isArray(workloads));
  number(activation.length, plan.binding ? 1 : 0, plan.binding ? 1000 : 0);
  for (const c of activation) keys(c, "input expected");
  number(workloads.length, 1, 12);
  const ids = new Set();
  for (const w of workloads) {
    keys(w, "id primary items repeats input expected");
    id(w.id);
    assert.ok(!ids.has(w.id), "duplicate workload");
    ids.add(w.id);
    assert.equal(typeof w.primary, "boolean");
    number(w.items, 1, 1000000);
    number(w.repeats, 1, 1024);
    assert.ok(
      w.repeats * w.items <= 2000000 &&
        w.repeats * Buffer.byteLength(JSON.stringify(w)) <= 16 * 1024 * 1024,
      "reduce repeats",
    );
  }
  assert.ok(
    workloads.some((w) => w.primary),
    "missing primary workload",
  );
}
export function strategies(plan) {
  return [
    "original",
    ...(plan.optimized ? ["optimized"] : []),
    ...plan.widths.flatMap((n) => ["control-" + n, "rust-" + n]),
  ];
}
// Balance positions and adjacent ordering with rotations and their reversals.
export function schedule(plan) {
  const arms = strategies(plan),
    n = arms.length;
  const first = arms.map((_, i) => (i % 2 ? (i + 1) / 2 : (n - i / 2) % n));
  const orders = arms.map((_, i) => first.map((j) => arms[(i + j) % n]));
  if (n % 2 && n > 1) orders.push(...orders.map((x) => x.toReversed()));
  return Array.from(
    { length: Math.ceil(12 / orders.length) * orders.length },
    (_, i) => orders[i % orders.length],
  );
}
export function sequence(workloads, block) {
  return workloads.map((_, i) => workloads[(i + block) % workloads.length]);
}
export function dispatch(arm, workload) {
  return arm.startsWith("rust-") || arm.startsWith("control-")
    ? Math.ceil(workload.items / Number(arm.split("-")[1]))
    : 0;
}
export function verifyTrial(t, manifest, block, arm) {
  const { fixtures, host } = manifest;
  assert.equal(t.manifest, hash(manifest));
  assert.deepEqual(t.host, host);
  assert.ok(["Battery", "AC", "unknown"].includes(manifest.power));
  assert.equal(t.startPower, manifest.power);
  assert.equal(t.endPower, manifest.power);
  assert.equal(t.block, block);
  assert.equal(t.arm, arm);
  keys(t.stages, "prepare finish");
  for (const flag of Object.values(t.stages))
    assert.equal(typeof flag, "boolean");
  const cases = sequence(fixtures.workloads, block);
  assert.equal(t.observations.length, cases.length);
  const rust = arm.startsWith("rust-");
  const owner = rust ? "rust" : "typescript";
  assert.equal(t.owner, owner);
  assert.equal(t.verified, rust ? fixtures.activation.length : 0);
  assert.equal(t.final, "typescript");
  assert.equal(t.disabled, rust);
  for (const [i, w] of cases.entries()) {
    const o = t.observations[i];
    assert.equal(o.id, w.id);
    assert.equal(o.output, outputHash(w.expected), "output");
    assert.equal(o.rollback, o.output, "rollback");
    assert.equal(o.rollbackNativeCalls, 0);
    const count = dispatch(arm, w);
    assert.equal(o.callsPerJob, count, "dispatch");
    assert.equal(
      o.nativeCalls,
      rust
        ? count * w.repeats * (rule.warmups + rule.samples + rule.probes)
        : 0,
      "native calls",
    );
    assert.equal(o.samples.length, rule.samples);
    assert.equal(o.probes.length, rule.probes);
    for (const sample of o.samples) {
      keys(sample, "ms cpuMs rssMiB");
      for (const value of Object.values(sample))
        assert.ok(Number.isFinite(value) && value > 0, "invalid sample");
    }
    for (const probe of o.probes) {
      keys(probe, "prepare component finish");
      for (const [key, value] of Object.entries(probe)) {
        if (key !== "component" && !t.stages[key])
          assert.equal(value, null, "absent stage");
        else
          assert.ok(
            Number.isFinite(value) && value > 0,
            "invalid " + key + " probe, increase repeats",
          );
      }
    }
  }
}
