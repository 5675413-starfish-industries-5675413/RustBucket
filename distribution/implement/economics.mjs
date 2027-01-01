import assert from "node:assert/strict";
import { pinned, day, validateCapture, workflowReport } from "./capture.mjs";
import { auditControls } from "./controls.mjs";

function exact(obj, keys) {
  assert.deepEqual(
    Object.keys(obj).sort(),
    keys.split(" ").sort(),
    "unexpected or missing fields",
  );
}
function amount(n, max = 1000000) {
  assert.ok(
    Number.isFinite(n) && n >= 0 && n <= max,
    "invalid cost or fraction",
  );
}
function policy(p) {
  exact(
    p,
    "schema days engineeringUsdPerHour computeUsdPerHour realizableFraction volumeFloor representative outputsReviewed native js",
  );
  assert.equal(p.schema, "rustbucket/costs-v1");
  assert.ok(Number.isInteger(p.days) && p.days >= 1 && p.days <= 1095);
  amount(p.engineeringUsdPerHour, 10000);
  amount(p.computeUsdPerHour, 10000);
  amount(p.realizableFraction, 1);
  amount(p.volumeFloor, 1);
  assert.ok(
    p.engineeringUsdPerHour > 0 && p.computeUsdPerHour > 0 && p.volumeFloor > 0,
  );
  for (const b of [p.representative, p.outputsReviewed])
    assert.equal(typeof b, "boolean");
  for (const c of [p.js, p.native]) {
    exact(
      c,
      "implementationHours reviewHours rolloutHours maintenanceHoursPerMonth oneTimeUsd monthlyUsd",
    );
    for (const value of Object.values(c)) amount(value);
  }
}
const hour = 3600e9;
function quantile(j, phase, mode, against) {
  const times = (k) =>
    j[phase]
      .filter((r) => r.slot.block >= 0 && r.slot.mode === k)
      .map((r) => r.ns);
  const target = times(mode);
  const saves = times(against)
    .map((ns, i) => ns - target[i])
    .sort((a, b) => a - b);
  return saves[Math.ceil(0.25 * saves.length) - 1];
}
function estimate(j, mode, against, p, volume, extraCost) {
  const savedNs = Math.min(
    ...["train", "validate"].map((phase) => quantile(j, phase, mode, against)),
  );
  const unitUsd = (savedNs / hour) * p.computeUsdPerHour * p.realizableFraction;
  const grossUsd = volume === null ? null : unitUsd * volume;
  const breakEvenRuns =
    unitUsd > 0 ? Math.max(0, Math.ceil(extraCost / unitUsd)) : null;
  return {
    savedNs,
    unitUsd,
    extraCostUsd: extraCost,
    grossUsd,
    netUsd: grossUsd === null ? null : grossUsd - extraCost,
    breakEvenRuns: Number.isSafeInteger(breakEvenRuns) ? breakEvenRuns : null,
  };
}
function costs(p, mode, qualificationUsd) {
  const c = mode === "js" ? p.js : p.native;
  const engineeringUsd =
    (c.implementationHours + c.reviewHours + c.rolloutHours) *
    p.engineeringUsdPerHour;
  const maintenanceUsd =
    ((c.maintenanceHoursPerMonth * p.engineeringUsdPerHour + c.monthlyUsd) *
      p.days) /
    30;
  const totalUsd =
    engineeringUsd + maintenanceUsd + c.oneTimeUsd + qualificationUsd;
  return {
    qualificationUsd,
    engineeringUsd,
    maintenanceUsd,
    oneTimeUsd: c.oneTimeUsd,
    totalUsd,
  };
}
export function evaluate(r, receipt, capture, p, asOf) {
  validateCapture(capture, receipt, r);
  policy(p);
  assert.ok(
    Number.isSafeInteger(asOf) && asOf >= capture.ended,
    "future capture",
  );
  const shared = [];
  if (capture.kind !== "production") shared.push("rehearsal");
  if (capture.durationMs < 7 * day) shared.push("short-window");
  if (asOf - capture.ended > 30 * day) shared.push("stale-window");
  if (!p.representative) shared.push("coverage-unconfirmed");
  if (!p.outputsReviewed) shared.push("outputs-unreviewed");
  if (!auditControls(r)) shared.push("uncontrolled");
  // Charge a full shared run to each standalone adoption. Older receipts
  // lack the total wall clock. Keep them diagnostic-only.
  const jobs = r.jobs.map((j, i) => {
    const { ok, failed, totalMs, job } = capture.counts[i];
    const blockers = [...shared];
    if (failed) blockers.push("failed-invocations");
    if (ok < 30) blockers.push("sparse");
    const measuredNs =
      r.controls?.elapsedNs ??
      j.spec.setupNs +
        [...j.train, ...j.validate, j.rollback].reduce(
          (sum, v) => sum + v.ns,
          0,
        );
    const qualificationUsd = (measuredNs / hour) * p.computeUsdPerHour;
    const perDay = (ok * day) / capture.durationMs;
    const projected =
      capture.kind === "production" && capture.durationMs >= 7 * day
        ? Math.floor(perDay * p.days * p.volumeFloor)
        : null;
    const original = ["lock", "decision"].map(
      (phase) => j[phase].evidence.costs.original.medianNs,
    );
    const meanMs = ok + failed ? totalMs / (ok + failed) : null;
    if (
      meanMs !== null &&
      (meanMs * 1e6 < Math.min(...original) / 2 ||
        meanMs * 1e6 > Math.max(...original) * 2)
    )
      blockers.push("duration-mismatch");
    const candidate = j.decision.selected;
    const options = {};
    for (const mode of j.spec.modes.filter(
      (k) => k !== "off" && k !== "original",
    )) {
      const cost = costs(p, mode, qualificationUsd);
      const eligible =
        j.lock.evidence.costs[mode].eligible &&
        j.decision.evidence.costs[mode].eligible;
      const vsOriginal = estimate(
        j,
        mode,
        "original",
        p,
        projected,
        cost.totalUsd,
      );
      const vsJs =
        mode !== "js" && j.spec.modes.includes("js")
          ? estimate(
              j,
              mode,
              "js",
              p,
              projected,
              cost.totalUsd - costs(p, "js", qualificationUsd).totalUsd,
            )
          : null;
      options[mode] = { eligible, cost, vsOriginal, vsJs };
    }
    if (candidate === "original") blockers.push("no-qualified-change");
    else {
      const option = options[candidate];
      assert.ok(option.eligible);
      if (projected !== null) {
        if (!(option.vsOriginal.netUsd > 0))
          blockers.push("cost-not-recovered");
        if (option.vsJs && !(option.vsJs.netUsd > 0 && option.vsJs.savedNs > 0))
          blockers.push("insufficient-increment-over-js");
      }
    }
    return {
      job,
      observed: { ok, failed, meanMs, windowMs: capture.durationMs },
      perDay: projected === null ? null : perDay,
      projected,
      qualificationNs: measuredNs,
      estimatedQualificationFloor: !r.controls,
      candidate,
      options,
      blockers,
      selected: blockers.length ? "original" : candidate,
    };
  });
  return {
    schema: "rustbucket/economics-v1",
    asOf,
    receipt,
    kind: capture.kind,
    days: p.days,
    jobs,
  };
}
export function economics(
  file,
  receipt,
  summaryFile,
  summaryPin,
  costFile,
  costPin,
  asOf = Date.now(),
) {
  const r = workflowReport(file, receipt);
  const summary = pinned(summaryFile, summaryPin);
  const p = pinned(costFile, costPin);
  return { ...evaluate(r, receipt, summary, p, asOf), summaryPin, costPin };
}
export function replay(reportFile, pin, ...args) {
  const report = pinned(reportFile, pin, 1048576);
  assert.deepEqual(
    report,
    economics(...args, report.asOf),
    "economic decision drift",
  );
  return { verified: true, asOf: report.asOf };
}
