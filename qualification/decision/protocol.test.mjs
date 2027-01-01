import test from "node:test";
import assert from "node:assert/strict";
import {
  hash,
  outputHash,
  rule,
  schedule,
  strategies,
  validate,
  verifyTrial,
} from "../../distribution/decision/protocol.mjs";
import {
  analyze,
  compare,
  decide,
} from "../../distribution/decision/analyze.mjs";
const plan = {
  schema: "rustbucket/decision-v1",
  component: "demo",
  adapter: "adapter.mjs",
  sources: [],
  fixtures: "data.json",
  binding: "native",
  widths: [1, 8],
  optimized: true,
  timeoutMs: 1000,
};
const input = { rows: [1, 2, 3] };
const fixtures = {
  activation: [{ input, expected: 6 }],
  workloads: [
    { id: "sum", items: 3, repeats: 1, input, expected: 6, primary: true },
  ],
};
const manifest = { plan, fixtures, host: { ci: false }, power: "AC" };
test("plan bounds and paths reject ambiguous workloads", () => {
  validate(plan, fixtures);
  for (const p of [
    { adapter: "../adapter" },
    { sources: ["data.json"] },
    { timeoutMs: 0 },
    { widths: [2] },
    { widths: [1, 1] },
    { optimized: 1 },
    { extra: true },
  ])
    assert.throws(() => validate({ ...plan, ...p }, fixtures));
  const w = fixtures.workloads[0];
  for (const workloads of [
    [w, w],
    [],
    [{ ...w, repeats: 0 }],
    [{ ...w, primary: false }],
    [{ ...w, input: Infinity }],
  ]) {
    assert.throws(() => validate(plan, { ...fixtures, workloads }));
  }
});
test("all supported arm counts have balanced position and predecessor frequencies", () => {
  for (const optimized of [true, false])
    for (let n = 0; n <= 4; n++) {
      const p = { optimized, widths: [1, 8, 32, 128].slice(0, n) };
      const orders = schedule(p),
        arms = strategies(p);
      assert.ok(orders.length >= 12);
      for (const id of arms) {
        for (let i = 0; i < arms.length; i++)
          assert.equal(
            orders.filter((o) => o[i] === id).length,
            orders.length / arms.length,
          );
        for (const next of arms.filter((x) => x !== id))
          assert.equal(
            orders.filter((o) => o[o.indexOf(id) + 1] === next).length,
            orders.length / arms.length,
          );
      }
    }
});
test("canonical results preserve array order and ignore object insertion order", () => {
  assert.equal(outputHash({ a: 1, b: 2 }), outputHash({ b: 2, a: 1 }));
  assert.notEqual(outputHash([1, 2]), outputHash([2, 1]));
});
function trial(arm, block) {
  const rust = arm.startsWith("rust-"),
    calls = arm.includes("-") ? (arm.endsWith("-1") ? 3 : 1) : 0;
  const ms = arm === "rust-8" ? 6 : arm === "optimized" ? 8 : 10;
  const samples = Array.from({ length: 5 }, () => ({
    ms,
    cpuMs: ms,
    rssMiB: 40,
  }));
  const probes = Array.from({ length: 3 }, () => ({
    prepare: 1,
    component: ms - 2,
    finish: 1,
  }));
  return {
    arm,
    block,
    host: manifest.host,
    stages: { prepare: true, finish: true },
    startPower: "AC",
    endPower: "AC",
    manifest: hash(manifest),
    owner: rust ? "rust" : "typescript",
    verified: rust ? 1 : 0,
    disabled: rust,
    final: "typescript",
    observations: [
      {
        samples,
        probes,
        output: hash(6),
        rollback: hash(6),
        rollbackNativeCalls: 0,
        id: "sum",
        callsPerJob: calls,
        nativeCalls: rust
          ? calls * (rule.warmups + rule.probes + rule.samples)
          : 0,
      },
    ],
  };
}
const series = () =>
  schedule(plan).flatMap((order, b) => order.map((id) => trial(id, b)));
test("a consistent gain over every control warrants only a pilot", () => {
  const r = analyze(manifest, series());
  assert.equal(r.decision.action, "pilot-rust");
  assert.equal(r.decision.strategy, "rust-8");
  assert.equal(r.workloads[0].binding[1].vsPerCall, 0.6);
  assert.match(r.workloads[0].findings.join(" "), /Width 8 reduced job time/);
  assert.equal(r.workloads[0].arms.original.largest, "component");
  assert.equal(r.workloads[0].comparisons["rust-8"].length, 3);
});
test("prefer optimized TS if Rust fails one reference or primary workload", () => {
  const [w] = analyze(manifest, series()).workloads;
  for (const idx of [0, 1, 2]) {
    const other = structuredClone(w);
    other.comparisons["rust-8"][idx].pass = false;
    assert.equal(decide(plan, [w, other]).action, "optimize-typescript");
    other.primary = false;
    assert.equal(decide(plan, [w, other]).action, "pilot-rust");
  }
});
test("mixed results need investigation and no meaningful gain retains TS", () => {
  const [w] = analyze(manifest, series()).workloads;
  for (const list of Object.values(w.comparisons))
    for (const c of list) c.pass = false;
  assert.equal(decide(plan, [w]).action, "investigate");
  for (const list of Object.values(w.comparisons))
    for (const c of list) c.ratio = 1;
  assert.equal(decide(plan, [w]).action, "retain-typescript");
  w.arms.original.resolved = false;
  assert.equal(decide(plan, [w]).reason, "increase-repeats");
});
test("no pilot without an optimized control or on CI", () => {
  const [w] = analyze(manifest, series()).workloads;
  assert.equal(
    decide({ ...plan, optimized: false }, [w]).reason,
    "test-optimized-typescript",
  );
  const m = { ...manifest, host: { ci: true } };
  const t = series().map((x) => ({ ...x, manifest: hash(m), host: m.host }));
  assert.equal(analyze(m, t).decision.reason, "ci-only");
});
test("paired ratios, win threshold, CPU, tail and RSS guards", () => {
  const a = {
    wall: Array(12).fill(10),
    cpu: [10],
    p95ms: 10,
    rssMiB: 50,
    resolved: true,
  };
  const b = {
    ...a,
    wall: [...Array(10).fill(9), 10, 10],
    cpu: [10.5],
    p95ms: 10.5,
    rssMiB: 60,
  };
  assert.ok(compare(a, b).pass);
  for (const extra of [
    { resolved: false },
    { wall: [...Array(9).fill(8), 11, 11, 11] },
    { wall: Array(12).fill(9.1) },
    { cpu: [10.6] },
    { p95ms: 10.6 },
    { rssMiB: 61 },
  ])
    assert.ok(!compare(a, { ...b, ...extra }).pass);
  assert.equal(
    compare({ ...a, wall: [1, 3, 10] }, { ...b, wall: [2, 1, 9] }).ratio,
    0.9,
  );
});
test("reject missing, duplicate or reordered launch", () => {
  const s = series();
  assert.throws(() => analyze(manifest, s.slice(1)));
  assert.throws(() => analyze(manifest, s.toReversed()));
  s[0] = s[1];
  assert.throws(() => analyze(manifest, s));
});
for (const [name, mutate] of Object.entries({
  "native fallback": (t) => (t.owner = "typescript"),
  "dispatch count": (_, o) => o.nativeCalls--,
  "stale output": (_, o) => (o.output = "x"),
  "failed rollback": (_, o) => o.rollbackNativeCalls++,
  "incomplete sample": (_, o) => o.samples.pop(),
  clock: (_, o) => (o.samples[0].ms = 0),
  resource: (_, o) => (o.samples[0].rssMiB = Infinity),
  "missing stage": (_, o) => delete o.probes[1].component,
  "power change": (t) => (t.endPower = "Battery"),
})) {
  test("reject " + name, () => {
    const t = trial("rust-8", 0);
    verifyTrial(t, manifest, 0, t.arm);
    mutate(t, t.observations[0]);
    assert.throws(() => verifyTrial(t, manifest, 0, t.arm));
  });
}

test("absent stages are explicit and cannot hide invalid or inconsistent measurements", () => {
  const s = series();
  for (const t of s) {
    t.stages.finish = false;
    for (const probe of t.observations[0].probes) probe.finish = null;
  }
  assert.equal(
    analyze(manifest, s).workloads[0].arms.original.stageMs.finish,
    null,
  );
  const t = s[0];
  t.observations[0].probes[0].finish = 0;
  assert.throws(() => analyze(manifest, s), /absent stage/);
  t.stages.finish = true;
  assert.throws(() => analyze(manifest, s), /invalid finish/);
  for (const probe of t.observations[0].probes) probe.finish = 1;
  assert.throws(() => analyze(manifest, s), /stage drift/);
  t.observations[0].probes[0].component = 0;
  assert.throws(() => analyze(manifest, s), /invalid component/);
});
