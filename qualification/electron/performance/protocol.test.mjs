import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkTrial,
  expected,
  jobs,
  metrics,
  order,
  plan,
  replay,
  report,
  screen,
} from "./protocol.mjs";

const profiles = jobs(0).map((id, i) => ({
  id,
  bounding: i !== 1,
  duration: 10,
  intervals: [
    [1, 2],
    [4, 5],
  ],
}));
function trial(i, owner) {
  const rust = owner === "rust";
  const state = {
    owner,
    reason: rust ? "verified" : "default",
    calls: 0,
    checked: rust ? 5 : 0,
    skipped: 0,
  };
  const base = { ms: rust ? 8 : 10, mainCpu: 1, skips: 0 };
  function media(id, native = rust) {
    const p = profiles.find((p) => p.id === id);
    return {
      ...base,
      id,
      ffCpu: 15,
      lag: 1,
      samples: 3,
      rss: 2 ** 20,
      calls: native ? 3 : 0,
      progress: [0, 0.5, 1],
      segments: expected(p).map(([start, end]) => ({ start, end })),
    };
  }
  function observations(n) {
    return [
      ...Array.from({ length: n }, () => jobs(i).map((id) => media(id))).flat(),
      ...Array.from({ length: n }, () => ({
        ...base,
        id: "replay",
        calls: rust ? plan.replayLines : 0,
        digest: replayHash,
      })),
    ];
  }
  const warm = observations(plan.warmups),
    rows = observations(plan.trials);
  const after = {
    ...state,
    calls: [...warm, ...rows].reduce((sum, x) => sum + x.calls, 0),
  };
  return {
    owner,
    index: i,
    electron: "45.0.0",
    node: "24.22.0",
    initial: state,
    after,
    warm,
    rows,
    rollback: media(jobs(i)[0], false),
    final: { ...after, owner: "typescript", reason: "disabled" },
  };
}
const replayHash = replay().digest;
const series = () =>
  Array.from({ length: plan.pairs }, (_, i) =>
    order(i).map((o) => trial(i, o)),
  ).flat();
test("counterbalance arm order and each of the six workload permutations", () => {
  const indices = Array.from({ length: 12 }, (_, i) => i);
  assert.equal(indices.filter((i) => order(i)[0] === "rust").length, 6);
  const permutations = indices.map((i) => jobs(i).join(","));
  assert.equal(new Set(permutations).size, 6);
  for (const s of permutations)
    assert.equal(permutations.filter((x) => x === s).length, 2);
});
test("midpoints include the trailing segment", () =>
  assert.deepEqual(expected(profiles[1]), [
    [0, 1.5],
    [1.5, 4.5],
    [4.5, 10],
  ]));
test("pair process medians before aggregation and pool jobs for nearest-rank tail", () => {
  const m = metrics(
    [
      [1, 1, 100],
      [3, 3, 4],
      [10, 10, 10],
    ],
    [
      [2, 2, 2],
      [1, 1, 2],
      [9, 9, 9],
    ],
  );
  assert.equal(m.paired, 0.9);
  assert.equal(m.wins, 2);
  assert.equal(m.p95ts, 100);
  assert.notEqual(m.paired, m.rust / m.ts);
});
test("every benefit and guardrail condition is necessary", () => {
  const pass = {
    ms: { paired: 0.9, wins: 10, p95ts: 100, p95rust: 105 },
    cpu: { paired: 1.05 },
    rss: { ts: 100, rust: 110 },
    timer: { p95ts: 1, p95rust: 3 },
  };
  assert.ok(screen(pass));
  for (const [field, key, n] of [
    ["ms", "paired", 0.91],
    ["ms", "wins", 9],
    ["ms", "p95rust", 106],
    ["cpu", "paired", 1.06],
    ["rss", "rust", 111],
    ["timer", "p95rust", 3.01],
  ]) {
    const r = structuredClone(pass);
    r[field][key] = n;
    assert.equal(screen(r), false);
  }
});
test("pilot cannot qualify, and a single failed primary rejects the migration", () => {
  const t = series();
  assert.equal(report(t.slice(0, 2), profiles, true).decision, "pilot-only");
  assert.equal(report(t, profiles).decision, "investigate-rust");
  for (const s of t.filter((s) => s.owner === "rust"))
    for (const row of s.rows) if (row.id === "speech") row.ms = 11;
  assert.equal(report(t, profiles).decision, "retain-typescript");
});
test("incomplete or reordered series fails", () => {
  const t = series();
  assert.throws(() => report(t.slice(1), profiles));
  assert.throws(() => report(t.reverse(), profiles));
});
test("cross-run drift below metadata tolerance still fails", () => {
  const t = series();
  t[1].rows[0].segments[0].start += 1e-8;
  assert.throws(() => report(t, profiles), /ordered segment drift/);
});
for (const [name, corrupt] of Object.entries({
  "silent fallback": (t) => (t.after.owner = "typescript"),
  "skipped dispatch": (t) => t.warm[0].skips++,
  "missing native calls": (t) => (t.rows[0].calls = 0),
  "invalid clock": (t) => (t.rows[1].ms = NaN),
  "missing CPU": (t) => (t.rows[0].ffCpu = 0),
  "backwards progress": (t) => (t.rows[2].progress = [0, 0.5, 0.4, 1]),
  "incorrect segment": (t) => t.rows[0].segments[0].start++,
  "bad replay": (t) => (t.rows.at(-1).digest = "x"),
  "rollback still native": (t) => (t.rollback.calls = 1),
  "failed disable": (t) => (t.final.owner = "rust"),
})) {
  test("reject " + name, () => {
    const t = trial(0, "rust");
    checkTrial(t, 0, "rust", profiles);
    corrupt(t);
    assert.throws(() => checkTrial(t, 0, "rust", profiles));
  });
}
