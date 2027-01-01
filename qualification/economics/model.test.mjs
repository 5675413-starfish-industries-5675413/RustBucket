import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { digest } from "../../distribution/implement/profile.mjs";
import { day } from "../../distribution/implement/capture.mjs";
import {
  targetId,
  issues,
  auditControls,
} from "../../distribution/implement/controls.mjs";
import { evaluate } from "../../distribution/implement/economics.mjs";

// Synthetic prices and observations exercise policy boundaries only.
function scenario(n = 100000) {
  const machine = ["linux", "x64", "test", "test", 8, "node", "v8"];
  const target = targetId(machine, 8);
  const s = {
    parallel: 8,
    target,
    temperatureC: 62,
    power: "AC",
    performance: true,
    ci: false,
    loadPerCore: 0.2,
  };
  const row = (mode, ns) => ({
    slot: { mode, block: 0 },
    before: { ...s },
    after: { ...s },
    ns,
  });
  const trials = (n) =>
    Array.from({ length: n }, () => [
      row("original", 1e9),
      row("js", 7e8),
      row("fixed", 2e8),
    ]).flat();
  const evidence = {
    costs: {
      original: { medianNs: 1e9 },
      js: { eligible: true },
      fixed: { eligible: true },
    },
  };
  const job = {
    spec: { setupNs: 100, id: "work", modes: ["original", "js", "fixed"] },
    train: trials(10),
    validate: trials(20),
    rollback: row("rollback", 1e9),
    lock: { evidence },
    decision: { selected: "fixed", evidence },
  };
  const controls = {
    schema: "rustbucket/controls-v1",
    target,
    dedicated: true,
    elapsedNs: 3600e9,
    start: s,
    end: s,
    calibration: Array.from({ length: 13 }, () => ({ ...s })),
  };
  const r = { machine, power: "AC", controls, jobs: [job], exports: ["fn"] };
  const p = JSON.parse(
    readFileSync(
      new URL("../../examples/migration/economics/costs.json", import.meta.url),
    ),
  );
  Object.assign(p, {
    representative: true,
    outputsReviewed: true,
    computeUsdPerHour: 10,
    days: 365,
  });
  const c = {
    schema: "rustbucket/capture-v1",
    kind: "production",
    receipt: "b".repeat(64),
    session: "a".repeat(64),
    ended: 10 * day,
    host: digest(JSON.stringify(machine)),
    durationMs: 7 * day,
    counts: [{ job: "work", ok: n, failed: 0, totalMs: n * 1000 }],
  };
  const run = (time = 10 * day) =>
    evaluate(r, "b".repeat(64), c, p, time).jobs[0];
  return { r, p, c, run, job, s };
}
test("observed frequency changes the decision with identical speed and cost", () => {
  const low = scenario(100).run(),
    high = scenario().run();
  assert.equal(low.selected, "original");
  assert.ok(low.blockers.includes("cost-not-recovered"));
  assert.equal(high.selected, "fixed");
  assert.equal(high.projected, Math.floor((100000 / 7) * 365 * 0.8));
  const f = high.options.fixed;
  assert.equal(f.cost.qualificationUsd, 10);
  assert.equal(f.cost.engineeringUsd, 2400);
  assert.equal(f.cost.maintenanceUsd, (100 * 365) / 30);
  assert.equal(f.vsOriginal.savedNs, 8e8);
  assert.equal(f.vsJs.savedNs, 5e8);
  assert.equal(
    f.vsOriginal.breakEvenRuns,
    Math.ceil((2410 + (100 * 365) / 30) / ((0.8 / 3600) * 10 * 0.75)),
  );
});
test("charge for rollout and maintenance and require incremental value over JS", () => {
  const { p, run } = scenario();
  p.native.oneTimeUsd = 3000;
  const v = run();
  assert.ok(v.options.fixed.vsOriginal.netUsd > 0);
  assert.ok(v.blockers.includes("insufficient-increment-over-js"));
  assert.equal(v.selected, "original");
  p.native.monthlyUsd = 10000;
  assert.ok(run().blockers.includes("cost-not-recovered"));
});
test("only the locked and validated strategy can be recommended", () => {
  const { job, run, p } = scenario();
  job.decision.selected = "original";
  assert.equal(run().selected, "original");
  job.decision.selected = "js";
  assert.equal(run().selected, "js");
  p.realizableFraction = 0;
  assert.equal(run().options.js.vsOriginal.breakEvenRuns, null);
  assert.equal(run().selected, "original");
});
test("a weaker training quartile limits extrapolation", () => {
  const { job, run } = scenario();
  for (const x of job.train.filter((x) => x.slot.mode === "fixed").slice(0, 3))
    x.ns = 1.1e9;
  assert.equal(run().options.fixed.vsOriginal.savedNs, -1e8);
  assert.equal(run().selected, "original");
});
test("rehearsals and short windows never extrapolate, old windows expire", () => {
  const { run, c } = scenario();
  assert.ok(run(41 * day).blockers.includes("stale-window"));
  assert.throws(() => run(9 * day));
  c.kind = "rehearsal";
  assert.equal(run().projected, null);
  c.kind = "production";
  c.durationMs = day;
  assert.equal(run().perDay, null);
  assert.ok(run().blockers.includes("short-window"));
});
test("block failed, sparse, unreviewed, unmatched duration and uncontrolled work", () => {
  for (const change of [
    (x) => x.c.counts[0].failed++,
    (x) => Object.assign(x.c.counts[0], { ok: 1, totalMs: 1000 }),
    (x) => (x.p.representative = false),
    (x) => (x.p.outputsReviewed = false),
    (x) => (x.c.counts[0].totalMs *= 3),
    (x) => delete x.r.controls,
  ]) {
    const x = scenario();
    change(x);
    assert.equal(x.run().selected, "original");
  }
});
test("reject receipt substitution, invalid counts and malformed costs", () => {
  for (const change of [
    (x) => (x.c.receipt = ""),
    (x) => (x.c.host = ""),
    (x) => (x.c.counts[0].ok = -1),
    (x) => (x.c.counts[0].ok = 2.5),
    (x) => (x.c.counts[0].job = "other"),
    (x) => (x.c.counts[0].raw = "secret"),
    (x) => (x.p.days = 0),
    (x) => (x.p.js.monthlyUsd = Infinity),
    (x) => (x.p.volumeFloor = 2),
    (x) => (x.p.realizableFraction = -1),
    (x) => (x.p.typo = 1),
    (x) => delete x.p.native.rolloutHours,
  ]) {
    const x = scenario();
    change(x);
    assert.throws(() => x.run());
  }
});
test("reject missing monitoring, target, power, thermal, load or governor drift", () => {
  for (const change of [
    (x) => x.r.controls.calibration.pop(),
    (x) => (x.r.controls.calibration[1].performance = false),
    (x) => (x.job.rollback.before.ci = true),
    (x) => (x.job.train[2].before.power = "Battery"),
    (x) => (x.job.validate[7].after.temperatureC = 81),
    (x) => (x.job.validate[0].after.temperatureC = null),
    (x) => (x.r.controls.target = "other"),
    (x) => (x.r.controls.elapsedNs = 1),
    (x) => (x.job.validate[1].after.loadPerCore = 0.51),
    (x) => (x.job.train[0].before.parallel = 1),
    (x) => delete x.job.train[1].before,
  ]) {
    const x = scenario();
    change(x);
    assert.throws(() => auditControls(x.r));
  }
  const x = scenario();
  assert.deepEqual(issues(x.r.machine, x.s), []);
  x.r.machine[0] = "darwin";
  assert.ok(issues(x.r.machine, x.s).includes("linux-x64-required"));
});
