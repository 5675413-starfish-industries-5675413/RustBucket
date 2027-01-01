import test from "node:test";
import assert from "node:assert/strict";
import {
  attribute,
  rank,
  costs,
  generate,
} from "../../distribution/opportunity/rank.mjs";
import { outputHash } from "../../distribution/decision/protocol.mjs";

const make = (file, name, id) => ({
  file,
  name,
  id,
  line: 2,
  column: 1,
  body: { line: 2, column: 32 },
  start: 7,
  end: 50,
  reasons: [],
});
const outer = make("a.ts", "work", "fn-1111111111111111");
const inner = make("b.ts", "work", "fn-2222222222222222");
const candidates = [outer, inner];
const frames = [
  { id: 1, name: "(root)", file: null, children: [2, 5] },
  { id: 2, file: "a.ts", name: "work", line: 2, column: 15, children: [3] },
  { id: 3, file: "b.ts", name: "work", line: 2, column: 13, children: [4] },
  { id: 4, file: "b.ts", name: "work", line: 2, column: 13, children: [] },
  { id: 5, name: "(idle)", file: null, children: [] },
];
const samples = [
  ...Array(60).fill(2),
  ...Array(30).fill(3),
  ...Array(20).fill(4),
  ...Array(10).fill(5),
];
const common = {
  ms: 120,
  cpuMs: 111,
  before: "Battery",
  after: "Battery",
  output: outputHash(77),
};
const cpu = {
  ...common,
  mode: "cpu",
  samples,
  frames,
  timeDeltas: samples.map(() => 1000),
};
const coverage = {
  ...common,
  mode: "coverage",
  ranges: candidates.map(({ file, name, start, end }, i) => ({
    file,
    name,
    start,
    end,
    count: i ? 1 : 200000,
  })),
};
const runs = [cpu, cpu, cpu, coverage];
const meta = {
  scan: { candidates, sources: { "a.ts": "a", "b.ts": "b" } },
  power: "Battery",
  config: { entry: "run.mjs", targets: [], expected: 77, timeoutMs: 5000 },
};
const windows = Array.from({ length: 27 }, (_, i) => ({
  width: [0, 1, 64][(i + Math.floor(i / 3)) % 3],
  ns: 512000,
  n: 512,
}));
test("same name in different modules, recursion counted once and unassigned frames preserved", () => {
  const a = attribute(cpu, candidates);
  assert.deepEqual(a.hits[outer.id], { self: 60, inclusive: 110, nearest: 60 });
  assert.deepEqual(a.hits[inner.id], { self: 50, inclusive: 50, nearest: 50 });
  assert.equal(a.unassigned, 10);
  assert.equal(a.idle, 10);
});
test("function name outside declaration header cannot steal attribution", () => {
  const p = structuredClone(cpu);
  p.frames[1].column = 60;
  assert.equal(attribute(p, candidates).hits[outer.id].inclusive, 0);
});
test("rank by repeated inclusive share, expose proxy cost, budget and alternative", () => {
  const r = rank(meta, runs, windows);
  assert.deepEqual(
    r.ranked.map((x) => x.id),
    [outer.id, inner.id],
  );
  assert.equal(r.ranked[0].budgetUs, 0.55);
  assert.equal(r.ranked[0].oneMs, 200);
  assert.equal(r.ranked[0].groupedMs, 3.125);
  assert.equal(r.ranked[0].action, "test-batching-or-typescript");
  assert.equal(r.ranked[1].action, "benchmark");
});
test("uncalibrated budgets do not fabricate costs or expected values", () => {
  const r = rank(meta, runs, null);
  assert.equal(r.cost, null);
  assert.equal(r.ranked[0].groupedMs, null);
  const draft = generate(meta, r)[outer.id];
  assert.equal(draft.ready, false);
  assert.deepEqual(draft.data.workloads, []);
});
test("hot internal function withheld and eligible candidate promoted", () => {
  const m = structuredClone(meta);
  m.scan.candidates[0].reasons = ["not-direct-export"];
  const r = rank(m, runs, null);
  assert.equal(r.ranked[0].id, inner.id);
  assert.ok(!generate(m, r)[outer.id]);
});
test("one fast run cannot authorize a benchmark", () => {
  const cold = { ...cpu, samples: [2], timeDeltas: [100] };
  const r = rank(meta, [cpu, cold, cold, coverage], null);
  assert.deepEqual(generate(meta, r), {});
});
test("coverage requires an unambiguous exact source range", () => {
  for (const ranges of [
    [{ ...coverage.ranges[0], end: 49 }],
    [...coverage.ranges, ...coverage.ranges],
  ]) {
    const r = rank(meta, [cpu, cpu, cpu, { ...coverage, ranges }], null);
    assert.equal(r.ranked[0].calls, null);
    assert.deepEqual(generate(meta, r), {});
  }
});
test("reject switched power, incomplete stream, malformed graph, or wrong workload", () => {
  for (const change of [
    { before: "AC" },
    { output: "wrong" },
    { samples: [123], timeDeltas: [0] },
    { timeDeltas: [] },
    { frames: [...frames, frames[1]] },
    { frames: [...frames, { id: 6, name: "cycle", children: [6] }] },
  ])
    assert.throws(() =>
      rank(meta, [{ ...cpu, ...change }, cpu, cpu, coverage], null),
    );
});
test("calibration rejects missing, reordered or impossible windows", () => {
  for (const bad of [
    windows.slice(1),
    windows.toReversed(),
    [{ ...windows[0], ns: 0 }, ...windows.slice(1)],
  ])
    assert.throws(() => costs(bad));
});
