import assert from "node:assert/strict";
import {
  rule,
  strategies,
  schedule,
  verifyTrial,
  dispatch,
} from "./protocol.mjs";

function median(values) {
  const a = values.toSorted((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
}
const p95 = (values) =>
  values.toSorted((a, b) => a - b)[Math.ceil(0.95 * values.length) - 1];
function summarize(groups, repeats) {
  const samples = groups.map((o) => o.samples);
  const centers = (key) =>
    samples.map((rows) => median(rows.map((s) => s[key])));
  const wall = centers("ms"),
    cpu = centers("cpuMs");
  const stages = ["prepare", "component", "finish"];
  const parts = Object.fromEntries(
    stages.map((k) => [
      k,
      groups[0].probes[0][k] === null
        ? null
        : median(groups.map((o) => median(o.probes.map((p) => p[k])))) /
          repeats,
    ]),
  );
  const total = Object.values(parts).reduce((a, b) => a + b);
  const share = parts.component / total;
  const largest = stages.toSorted((a, b) => parts[b] - parts[a])[0];
  return {
    wall,
    cpu,
    ms: median(wall) / repeats,
    cpuMs: median(cpu) / repeats,
    p95ms: p95(samples.flat().map((s) => s.ms)) / repeats,
    rssMiB: median(centers("rssMiB")),
    stageMs: parts,
    largest,
    componentFraction: share,
    cpuPerWall: median(cpu) / median(wall),
    resolved: median(wall) >= rule.minimumWindowMs,
  };
}
export function compare(a, b) {
  const ratios = b.wall.map((v, i) => v / a.wall[i]);
  const wins = ratios.filter((x) => x < 1).length;
  const ratio = median(ratios);
  const tail = b.p95ms / a.p95ms;
  const cpuRatio = median(b.cpu.map((v, i) => v / a.cpu[i]));
  const rssDelta = b.rssMiB - a.rssMiB;
  const reasons = [];
  if (!a.resolved || !b.resolved) reasons.push("short-window");
  if (ratio > rule.maxRatio) reasons.push("insufficient-benefit");
  if (wins < Math.ceil(ratios.length * rule.winFraction))
    reasons.push("inconsistent");
  if (tail > rule.maxTail) reasons.push("tail");
  if (cpuRatio > rule.maxCpu) reasons.push("cpu");
  if (rssDelta > rule.extraMiB) reasons.push("memory");
  return {
    ratio,
    wins,
    tail,
    cpuRatio,
    rssDelta,
    reasons,
    pass: !reasons.length,
  };
}
export function decide(plan, workloads) {
  const primary = workloads.filter((w) => w.primary);
  const rust = plan.widths.map((n) => "rust-" + n);
  const allPass = (id) =>
    primary.every((w) => w.comparisons[id].every((c) => c.pass));
  if (primary.some((w) => !w.arms.original.resolved))
    return { action: "investigate", reason: "increase-repeats" };
  const eligible = rust.filter(allPass);
  if (eligible.length) {
    const worst = (id) =>
      Math.max(
        ...primary.flatMap((w) => w.comparisons[id].map((c) => c.ratio)),
      );
    const strategy = eligible.toSorted((a, b) => worst(a) - worst(b))[0];
    if (!plan.optimized)
      return {
        action: "investigate",
        reason: "test-optimized-typescript",
        strategy,
      };
    return {
      action: "pilot-rust",
      reason: "beats-typescript-controls",
      strategy,
    };
  }
  if (plan.optimized && allPass("optimized"))
    return {
      action: "optimize-typescript",
      reason: "verified-typescript-gain",
      strategy: "optimized",
    };
  const candidates = [...rust, ...(plan.optimized ? ["optimized"] : [])];
  if (primary.some((w) => candidates.some((id) => !w.arms[id].resolved)))
    return { action: "investigate", reason: "increase-repeats" };
  if (
    primary.some((w) =>
      candidates.some((id) => w.comparisons[id][0].ratio <= rule.maxRatio),
    )
  )
    return { action: "investigate", reason: "mixed-or-guarded-benefit" };
  if (
    !rust.length &&
    primary.some((w) => w.arms.original.componentFraction >= 0.5)
  )
    return { action: "investigate", reason: "profile-component-before-port" };
  return {
    action: "retain-typescript",
    reason: rust.length ? "no-material-gain" : "profile-surrounding-work",
    strategy: "original",
  };
}
export function analyze(manifest, trials) {
  const { plan, fixtures } = manifest;
  const orders = schedule(plan),
    names = strategies(plan);
  assert.equal(
    trials.length,
    orders.length * names.length,
    "incomplete campaign",
  );
  const grouped = Object.fromEntries(names.map((id) => [id, []]));
  let pos = 0;
  for (const [block, order] of orders.entries())
    for (const arm of order) {
      const t = trials[pos++];
      verifyTrial(t, manifest, block, arm);
      assert.deepEqual(t.stages, trials[0].stages, "stage drift");
      grouped[arm].push(t);
    }
  const workloads = fixtures.workloads.map((w) => {
    const arms = Object.fromEntries(
      names.map((id) => {
        const groups = grouped[id].map((t) =>
          t.observations.find((o) => o.id === w.id),
        );
        return [
          id,
          { ...summarize(groups, w.repeats), callsPerJob: dispatch(id, w) },
        ];
      }),
    );
    const comparisons = {};
    for (const id of names.slice(1)) {
      const controls = ["original"];
      if (id.startsWith("rust-")) {
        if (plan.optimized) controls.push("optimized");
        controls.push(id.replace("rust-", "control-"));
      }
      comparisons[id] = controls.map((control) => ({
        control,
        ...compare(arms[control], arms[id]),
      }));
    }
    const binding = plan.widths.map((width) => {
      const native = arms["rust-" + width],
        control = arms["control-" + width];
      return {
        width,
        dispatches: native.callsPerJob,
        withValidationVsOriginal: compare(arms.original, control).ratio,
        nativeVsMatchedControl: compare(control, native).ratio,
        vsPerCall: compare(arms["rust-1"], native).ratio,
        componentDeltaMs: native.stageMs.component - control.stageMs.component,
      };
    });
    const baseline = arms.original;
    const fastest = binding.toSorted((a, b) => a.vsPerCall - b.vsPerCall)[0];
    const findings = [];
    if (!baseline.resolved)
      findings.push("The original window is too short for a decision.");
    else if (baseline.componentFraction < 0.1)
      findings.push(
        "At the observed stage mix, eliminating component work alone would save less than 10% if all other costs stayed fixed.",
      );
    else if (baseline.largest !== "component")
      findings.push(
        "Profile " +
          baseline.largest +
          " first. It consumed the largest share of the original probe.",
      );
    else
      findings.push(
        "The component is the largest stage. Inspect its algorithm before changing the execution boundary.",
      );
    if (fastest && fastest.width > 1 && fastest.vsPerCall <= 0.9)
      findings.push(
        "Width " +
          fastest.width +
          " reduced job time versus per-call Rust by " +
          ((1 - fastest.vsPerCall) * 100).toFixed(1) +
          "% at the paired median.",
      );
    if (fastest && fastest.withValidationVsOriginal > 1.1)
      findings.push(
        "At width " +
          fastest.width +
          " the TypeScript wrapper alone adds substantial work. Profile splitting, value checks and merging.",
      );
    if (fastest && fastest.nativeVsMatchedControl > 1.1)
      findings.push(
        "Rust at width " +
          fastest.width +
          " was slower than the same wrapped TypeScript path. Check conversion and native work together.",
      );
    return {
      findings,
      id: w.id,
      primary: w.primary,
      items: w.items,
      repeats: w.repeats,
      arms,
      comparisons,
      binding,
    };
  });
  const decision = manifest.host.ci
    ? { action: "investigate", reason: "ci-only" }
    : decide(plan, workloads);
  return {
    schema: "rustbucket/decision-report-v1",
    component: plan.component,
    host: manifest.host,
    power: manifest.power,
    blocks: orders.length,
    launches: trials.length,
    workloads,
    decision,
  };
}
const advice = {
  "ci-only":
    "CI checks functionality only. Collect a new series on a representative host.",
  "increase-repeats":
    "Increase the number of jobs per timed window and collect fresh evidence.",
  "beats-typescript-controls":
    "Qualify this width in the host application with its original tests, operational rollback and production-like load before enabling it.",
  "test-optimized-typescript":
    "Measure an optimized TypeScript control before considering native adoption.",
  "verified-typescript-gain":
    "Validate the TypeScript optimization in the host application first.",
  "mixed-or-guarded-benefit":
    "Inspect conflicting workloads and failed resource limits before changing the implementation.",
  "profile-component-before-port":
    "Profile the original component and try an optimized TypeScript alternative before a native port.",
  "profile-surrounding-work":
    "Investigate the preparation and finishing stages before porting this component.",
  "no-material-gain":
    "Keep the original implementation. Revisit the boundary only if the workload changes.",
};
const n = (v) => (v === null ? "—" : v.toFixed(3));
export function markdown(report) {
  const d = report.decision;
  const lines = [
    "# Migration decision for " + report.component,
    "",
    "**" + d.action + "**" + (d.strategy ? " · " + d.strategy : ""),
    "",
    advice[d.reason],
    "",
    "Local component screen across " +
      report.blocks +
      " matched blocks. Lower ratios are better. No routing changes.",
    "",
    "Runtime Node " +
      report.host.node +
      " on " +
      report.host.os +
      " " +
      report.host.arch +
      ". Power source " +
      report.power +
      ".",
    "",
    "Each primary workload requires a paired time ratio ≤ 0.90 and wins in at least five sixths of blocks. Limits are +5% p95 and CPU, +10 MiB RSS. Median windows below 0.5 ms need more repetitions.",
    "",
  ];
  for (const w of report.workloads) {
    const o = w.arms.original;
    lines.push(
      "## " + w.id + (w.primary ? " · primary" : " · diagnostic"),
      "",
      "Largest measured original stage is " +
        o.largest +
        ". Component share is " +
        (o.componentFraction * 100).toFixed(1) +
        "% with " +
        n(o.cpuPerWall) +
        " process CPU ms per elapsed ms. Stage probes run separately.",
      "",
      ...w.findings.map((f) => "- " + f),
      "",
      "| Route | ms/job | p95 window ms/job | CPU ms/job | RSS MiB | Prepare ms | Component ms | Finish ms |",
      "|---|---:|---:|---:|---:|---:|---:|---:|",
    );
    for (const [id, a] of Object.entries(w.arms))
      lines.push(
        "| " +
          id +
          " | " +
          [
            a.ms,
            a.p95ms,
            a.cpuMs,
            a.rssMiB,
            a.stageMs.prepare,
            a.stageMs.component,
            a.stageMs.finish,
          ]
            .map(n)
            .join(" | ") +
          " |",
      );
    lines.push(
      "",
      "| Route | Reference | Paired ratio | Wins | Failed criteria |",
      "|---|---|---:|---:|---|",
    );
    for (const [id, list] of Object.entries(w.comparisons))
      for (const c of list)
        lines.push(
          "| " +
            id +
            " | " +
            c.control +
            " | " +
            n(c.ratio) +
            " | " +
            c.wins +
            "/" +
            report.blocks +
            " | " +
            (c.reasons.join(", ") || "none") +
            " |",
        );
    if (w.binding.length) {
      lines.push(
        "",
        "| Chunk width | Calls/job | Wrapped TS / original | Rust / wrapped TS | Rust / per-call Rust |",
        "|---:|---:|---:|---:|---:|",
      );
      for (const b of w.binding)
        lines.push(
          "| " +
            b.width +
            " | " +
            b.dispatches +
            " | " +
            [b.withValidationVsOriginal, b.nativeVsMatchedControl, b.vsPerCall]
              .map(n)
              .join(" | ") +
            " |",
        );
    }
    lines.push("");
  }
  lines.push(
    "Wrapped TypeScript shares the chunking, validation and merge path. Ratios include the whole job. Differences combine multiple costs and cannot isolate raw FFI overhead.",
    "",
  );
  return lines.join("\n");
}
