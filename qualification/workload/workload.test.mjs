import { test } from "node:test";
import assert from "node:assert/strict";
import {
  windowFor,
  analyze as profileRule,
  digest,
  grid,
  host,
} from "../../distribution/implement/profile.mjs";
import { choose } from "../../distribution/implement/planner.mjs";
import { schedule, protocol, compare, jobs, check } from "./protocol.mjs";
const rule = { threshold: 1638400, maximum: 4194304 };
test("recent dense batches accumulate, a sparse call breaks the streak", () => {
  const w = windowFor(rule);
  const score = () => w.score(40, 64, 102400);
  for (let i = 0; i < 15; i++) assert.equal(score(), false);
  assert.ok(score());
  for (const [n, width, cells] of [
    [4, 64, 16000],
    [32, 4, 1024],
    [32, 64, 24000],
    [256, 64, 4194305],
  ]) {
    assert.ok(w.score(160, 64, rule.threshold));
    assert.equal(w.score(n, width, cells), false);
    assert.equal(score(), false);
  }
  w.reset();
  assert.equal(score(), false);
});
test("unbounded small workloads never activate and old dense work ages out", () => {
  const w = windowFor(rule);
  for (let i = 0; i < 10000; i++) assert.equal(w.score(16, 64, 16384), false);
  assert.ok(w.score(160, 64, rule.threshold));
  for (let i = 0; i < 31; i++) assert.ok(w.score(16, 64, 16384));
  assert.equal(w.score(16, 64, 16384), false);
  assert.equal(
    windowFor({ ...rule, threshold: null }).score(256, 64, rule.maximum),
    false,
  );
});
const pin = digest("profile");
const models = [
  { kind: "distance", name: "score" },
  { kind: "line", name: "line" },
];
function calibrated() {
  const entries = models.map((m) => {
    const rows = ["train", "holdout"].flatMap((phase) =>
      grid(m.kind).flatMap((size, i) =>
        Array.from({ length: 6 }, (_, pair) => ({
          phase,
          size,
          pair,
          first: pair % 2 ? "native" : "control",
          calls: 1,
          input: digest(JSON.stringify([phase, size, pair])),
          nativeHash: pin,
          controlHash: pin,
          native: m.kind === "distance" && i >= 3 ? 70 : 120,
          control: 100,
        })),
      ),
    );
    return { ...m, rows, rule: profileRule(m.kind, rows) };
  });
  return {
    schema: "rustbucket/activation-v1",
    host: host(),
    candidate: pin,
    verified: pin,
    entries,
  };
}
const state = (projected) => ({
  mode: "observe",
  profile: pin,
  disabled: false,
  unavailable: false,
  work: 4000000,
  projected,
  native: 0,
  calls: 0,
  loads: 0,
});
const row = (work) => ({ score: state(work), line: state(0) });
test("route only qualified exports, with no cross-process pooling", () => {
  const profile = calibrated();
  assert.deepEqual(choose(profile, models, null, pin), {
    mode: "observe",
    exports: ["score"],
  });
  assert.deepEqual(choose(profile, models, [row(900000), row(900000)], pin), {
    mode: "original",
    exports: [],
  });
  assert.deepEqual(choose(profile, models, [row(1638400), row(0)], pin), {
    mode: "workload",
    exports: ["score"],
  });
  profile.entries.shift();
  assert.deepEqual(choose(profile, models.slice(1), null, pin), {
    mode: "original",
    exports: [],
  });
});
test("reject incomplete, stale, impossible or active observations", () => {
  const p = calibrated();
  for (const mutation of [
    { profile: "old" },
    { mode: "adaptive" },
    { calls: 2 },
    { disabled: true },
    { loads: 1 },
    { projected: 5e7 },
    { work: -1 },
    { projected: 1.2 },
  ]) {
    const r = row(2000000);
    Object.assign(r.score, mutation);
    assert.throws(() => choose(p, models, [r], pin));
  }
  for (const list of [
    [],
    [{}],
    Array(257).fill(row(0)),
    [{ score: state(0), line: state(99) }],
  ])
    assert.throws(() => choose(p, models, list, pin));
});
test("each mode occupies each launch position four times for every job", () => {
  const measured = schedule().filter((s) => s.block >= 0);
  assert.equal(measured.length, 600);
  for (const [job, count] of Object.entries(jobs)) {
    const list = measured.filter((s) => s.job === job);
    for (const arm of count === null ? protocol.sqlModes : protocol.docModes) {
      for (let k = 0; k < 5; k++)
        assert.equal(
          list.filter((s, i) => i % 5 === k && s.arm === arm).length,
          4,
        );
    }
  }
});
test("reject hidden preloads and missing dispatch proof", () => {
  const slot = { arm: "planned", job: "short", block: 0 };
  const r = {
    slot,
    mode: "original",
    before: "AC",
    after: "AC",
    preload: false,
    ns: 500,
    start: 0,
    end: 1,
    status: 0,
    trace: [],
    stdout: pin,
    stderr: pin,
    output: pin,
  };
  const meta = { source: "AC", plans: { short: { mode: "original" } } };
  check(r, slot, meta);
  for (const changes of [
    { preload: true },
    { trace: [{}] },
    { after: "Battery" },
    { mode: "adaptive" },
    { ns: 0 },
  ])
    assert.throws(() => check({ ...r, ...changes }, slot, meta));
});
test("a median alone cannot override losses, tail regression or missing blocks", () => {
  const fast = Array(20).fill(65),
    base = Array(20).fill(100);
  assert.ok(compare(fast, base).pass);
  assert.equal(compare(fast.with(0, 110).with(1, 110), base).pass, false);
  assert.equal(compare(fast.fill(101, 0, 4), base).pass, false);
  assert.throws(() => compare(fast.slice(1), base));
});
