import assert from "node:assert/strict";
import { workflowReport, pinned } from "../implement/capture.mjs";
import { evaluate } from "../implement/economics.mjs";
import { auditControls } from "../implement/controls.mjs";

const actions = {
  rehearsal: "Obtain consent for a representative production window.",
  "short-window": "Observe at least seven complete days.",
  "stale-window": "Collect a new window ending within 30 days.",
  "coverage-unconfirmed": "Confirm job mapping, volume and seasonality.",
  "outputs-unreviewed": "Independently verify stored outputs.",
  uncontrolled: "Repeat on an approved dedicated Linux x64 host.",
  sparse: "Collect at least 30 successful runs of this job.",
  "failed-invocations": "Investigate failures before a new window.",
  "duration-mismatch": "Check that the benchmark represents observed jobs.",
  "no-qualified-change": "Keep the original. No timing change qualified.",
  "cost-not-recovered": "The projected volume does not recover costs.",
  "insufficient-increment-over-js": "Review the optimized JS alternative.",
  "missing-costs": "Supply pinned workload counts and project costs.",
};
const names = {
  original: "Original",
  js: "Optimized JS",
  off: "Patched, off",
  fixed: "Fixed Rust",
  adaptive: "Adaptive",
  workload: "Workload window",
};
const money = (n) => (n === null ? "unavailable" : "$" + n.toFixed(2));
const count = (n) => (n === null ? "unavailable" : n.toLocaleString("en-US"));
export function summarize(r, pin, model) {
  const controlled = auditControls(r);
  const { passed, pending = 0 } = r.tests.original;
  assert.ok(
    Number.isSafeInteger(passed) &&
      Number.isSafeInteger(pending) &&
      pending >= 0 &&
      r.restored === true,
  );
  return {
    schema: "rustbucket/review-v1",
    pin,
    controlled,
    restored: r.restored,
    passed,
    pending,
    economics: model
      ? {
          kind: model.kind,
          days: model.days,
          asOf: model.asOf,
          summaryPin: model.summaryPin,
          costPin: model.costPin,
        }
      : null,
    jobs: r.jobs.map((j, i) => {
      const m = model?.jobs[i];
      const chosen = j.decision.selected;
      const blockers = m?.blockers ?? [
        ...(!controlled ? ["uncontrolled"] : []),
        chosen === "original" ? "no-qualified-change" : "missing-costs",
      ];
      const option = m?.options[chosen];
      const modes = j.spec.modes.map((mode) => {
        assert.ok(Object.hasOwn(names, mode));
        const c = j.decision.evidence.costs[mode];
        return {
          mode,
          medianMs: c.medianNs / 1e6,
          p95Ms: c.p95Ns / 1e6,
          wins: c.compared.original.wins,
          nativeLaunches: j.validate.filter(
            (row) =>
              row.slot.block >= 0 && row.slot.mode === mode && row.native > 0,
          ).length,
        };
      });
      return {
        job: j.spec.id,
        timingChoice: chosen,
        reason: j.decision.reason,
        selected: m?.selected ?? "original",
        next: blockers.map((x) => actions[x]),
        blockers,
        validationBlocks: r.protocol.validate,
        modes,
        observed: m?.observed ?? null,
        projected: m?.projected ?? null,
        comparison: option ?? null,
      };
    }),
  };
}
function markdown(r) {
  const lines = [
    "# Migration review",
    "",
    r.controlled
      ? "**Dedicated target checks passed.**"
      : "**Exploratory evidence.** Controlled qualification is still required.",
    "",
    r.passed +
      " upstream checks passed at each stage. " +
      r.pending +
      " pending. The application was restored and checked.",
    "",
    "| Job | Timing choice | Recommendation |",
    "| --- | --- | --- |",
  ];
  for (const j of r.jobs)
    lines.push(
      "| " +
        j.job +
        " | " +
        names[j.timingChoice] +
        " | " +
        (j.selected === "original"
          ? "Keep original"
          : "Review pilot for " + names[j.selected]) +
        " |",
    );
  if (r.economics)
    lines.push(
      "",
      "Workload source **" +
        r.economics.kind +
        "** · " +
        r.economics.days +
        "-day cost horizon · reviewed " +
        new Date(r.economics.asOf).toISOString().slice(0, 10) +
        ".",
    );
  lines.push(
    "",
    "Validation results include " +
      r.jobs[0].validationBlocks +
      " measured processes per strategy. Native launches count processes with at least one native dispatch.",
  );
  for (const j of r.jobs) {
    lines.push(
      "",
      "## " + j.job,
      "",
      "| Strategy | Median ms | p95 ms | Wins over original | Native launches |",
      "| --- | ---: | ---: | ---: | ---: |",
    );
    for (const m of j.modes)
      lines.push(
        "| " +
          names[m.mode] +
          " | " +
          m.medianMs.toFixed(2) +
          " | " +
          m.p95Ms.toFixed(2) +
          " | " +
          (m.mode === "original" ? "—" : m.wins) +
          " | " +
          m.nativeLaunches +
          " |",
      );
    if (j.observed)
      lines.push(
        "",
        j.observed.ok +
          (j.observed.ok === 1 ? " success and " : " successes and ") +
          j.observed.failed +
          (j.observed.failed === 1
            ? " failure observed over "
            : " failures observed over ") +
          (j.observed.windowMs / 1000).toFixed(2) +
          " seconds. " +
          (j.projected === null
            ? "No volume projection."
            : "Projected volume of " + count(j.projected) + " launches."),
      );
    if (j.comparison) {
      const { cost, vsOriginal, vsJs } = j.comparison;
      lines.push(
        "",
        "Estimated adoption cost of " +
          money(cost.totalUsd) +
          " includes " +
          money(cost.engineeringUsd) +
          " for engineering and " +
          money(cost.maintenanceUsd) +
          " for upkeep.",
        "",
        "| Comparison | Break-even launches | Projected net USD |",
        "| --- | ---: | ---: |",
        "| Versus original | " +
          count(vsOriginal.breakEvenRuns) +
          " | " +
          money(vsOriginal.netUsd) +
          " |",
      );
      if (vsJs)
        lines.push(
          "| Versus optimized JS | " +
            count(vsJs.breakEvenRuns) +
            " | " +
            money(vsJs.netUsd) +
            " |",
        );
    }
    lines.push(
      "",
      "### Next steps",
      "",
      ...(j.next.length
        ? j.next.map((x) => "- " + x)
        : [
            "- Review a limited pilot and its rollback procedure before any activation.",
          ]),
    );
  }
  lines.push("", "## Evidence", "", "Workflow SHA-256 \x60" + r.pin + "\x60");
  if (r.economics)
    lines.push(
      "",
      "Capture SHA-256 \x60" + r.economics.summaryPin + "\x60",
      "",
      "Cost assumptions SHA-256 \x60" + r.economics.costPin + "\x60",
    );
  lines.push(
    "",
    "Receipt replay checks recorded decisions. Review raw files and workload representativeness separately. No route has been enabled.",
  );
  return lines.join("\n");
}
export function render(args) {
  const json = args.at(-1) === "--json";
  if (json) args = args.slice(0, -1);
  assert.ok(
    args.length === 2 || (args.length === 7 && args[2] === "--costs"),
    "Usage: rustbucket report EVIDENCE PIN [--costs CAPTURE PIN COSTS PIN] [--json]",
  );
  const [file, pin, , counts, summaryPin, costs, costPin] = args;
  const report = workflowReport(file, pin);
  const model =
    counts === undefined
      ? null
      : {
          ...evaluate(
            report,
            pin,
            pinned(counts, summaryPin),
            pinned(costs, costPin),
            Date.now(),
          ),
          summaryPin,
          costPin,
        };
  const review = summarize(report, pin, model);
  return json ? review : markdown(review);
}
