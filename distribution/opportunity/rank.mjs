import assert from "node:assert/strict";
import { outputHash, validate } from "../decision/protocol.mjs";
const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];
export function costs(windows) {
  if (windows === null) return null;
  assert.equal(windows.length, 27);
  const results = {};
  for (const [i, w] of windows.entries()) {
    assert.equal(w.width, [0, 1, 64][(Math.floor(i / 3) + (i % 3)) % 3]);
    assert.ok(w.n === 512 && Number.isSafeInteger(w.ns) && w.ns > 0);
  }
  for (const width of [0, 1, 64]) {
    const samples = windows
      .filter((x) => x.width === width)
      .map((x) => x.ns / x.n / 1000);
    results[width] = {
      medianUs: median(samples),
      minUs: Math.min(...samples),
      maxUs: Math.max(...samples),
    };
  }
  return results;
}
const contains = (c, f) =>
  c.file === f.file &&
  c.name === f.name &&
  (f.line > c.line || (f.line === c.line && f.column >= c.column)) &&
  (f.line < c.body.line ||
    (f.line === c.body.line && f.column <= c.body.column + 1));
export function attribute(profile, candidates) {
  const { frames, samples, timeDeltas } = profile;
  assert.ok(
    Array.isArray(frames) && frames.length > 0 && frames.length <= 20000,
  );
  assert.ok(
    samples.length > 0 &&
      samples.length === timeDeltas.length &&
      samples.length <= 250000,
  );
  assert.ok(timeDeltas.every(Number.isSafeInteger));
  const nodes = new Map(),
    parent = new Map(),
    matched = new Map();
  const byFile = new Map();
  for (const c of candidates) {
    if (!byFile.has(c.file)) byFile.set(c.file, []);
    byFile.get(c.file).push(c);
  }
  for (const f of frames) {
    assert.ok(
      Number.isSafeInteger(f.id) && f.id > 0 && !nodes.has(f.id),
      "duplicate frame",
    );
    nodes.set(f.id, f);
    const found = (byFile.get(f.file) ?? []).filter((c) => contains(c, f));
    if (found.length === 1) matched.set(f.id, found[0].id);
    for (const child of f.children) {
      assert.ok(!parent.has(child), "multiple parents");
      parent.set(child, f.id);
    }
  }
  const roots = frames.filter((f) => !parent.has(f.id));
  assert.ok(
    roots.length === 1 &&
      roots[0].name === "(root)" &&
      parent.size === frames.length - 1,
    "profile tree",
  );
  const counts = new Map();
  for (const id of samples) {
    assert.ok(nodes.has(id), "missing sample frame");
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const hits = Object.fromEntries(
    candidates.map((c) => [c.id, { self: 0, inclusive: 0, nearest: 0 }]),
  );
  let unassigned = 0,
    idle = 0,
    gc = 0;
  for (const f of frames) {
    let id = f.id,
      depth = 0;
    const ancestors = new Set();
    while (id !== undefined) {
      assert.ok(++depth <= 512 && nodes.has(id), "invalid profile chain");
      if (matched.has(id)) ancestors.add(matched.get(id));
      id = parent.get(id);
    }
    const count = counts.get(f.id) ?? 0;
    if (f.file === null && f.name === "(idle)") idle += count;
    if (f.file === null && f.name === "(garbage collector)") gc += count;
    if (matched.has(f.id)) hits[matched.get(f.id)].self += count;
    if (!ancestors.size) unassigned += count;
    else hits[ancestors.values().next().value].nearest += count;
    for (const key of ancestors) hits[key].inclusive += count;
  }
  return { total: samples.length, idle, gc, unassigned, hits };
}
export function rank(meta, runs, windows) {
  const { scan, config } = meta;
  const candidates = scan.candidates;
  assert.equal(runs.length, 4);
  const cost = costs(windows);
  for (const [i, r] of runs.entries()) {
    assert.equal(r.mode, i === 3 ? "coverage" : "cpu");
    assert.equal(r.output, outputHash(config.expected), "workload result");
    assert.ok(
      Number.isFinite(r.ms) &&
        r.ms > 0 &&
        Number.isFinite(r.cpuMs) &&
        r.cpuMs >= 0,
    );
    assert.equal(r.before, meta.power);
    assert.equal(r.after, meta.power);
  }
  const profiles = runs.slice(0, 3).map((r) => attribute(r, candidates));
  const counts = runs[3].ranges;
  const ranked = candidates
    .map((c) => {
      const matches = counts.filter(
        (f) =>
          c.name === f.name &&
          c.file === f.file &&
          c.start === f.start &&
          c.end === f.end,
      );
      const calls = matches.length === 1 ? matches[0].count : null;
      if (calls !== null) assert.ok(Number.isSafeInteger(calls) && calls > 0);
      const hits = profiles.map((p) => p.hits[c.id]);
      const shares = hits.map((h, i) => h.inclusive / profiles[i].total);
      const fraction = median(shares);
      const timeMs = median(shares.map((v, i) => v * runs[i].ms));
      const stable =
        hits.filter(
          (h, i) =>
            profiles[i].total - profiles[i].idle >= 100 &&
            h.inclusive >= 10 &&
            shares[i] >= 0.05,
        ).length >= 2;
      const reasons = [...c.reasons];
      if (c.file === config.entry) reasons.push("workload-driver");
      if (!calls) reasons.push("no-exact-count");
      if (!stable) reasons.push("insufficient-samples");
      const budgetUs = calls ? (timeMs * 1000) / calls : null;
      const oneMs = calls && cost ? (cost[1].medianUs * calls) / 1000 : null;
      const groupedMs =
        calls && cost
          ? (cost[64].medianUs * Math.ceil(calls / 64)) / 1000
          : null;
      const action = reasons.includes("workload-driver")
        ? "exclude-driver"
        : !stable
          ? "collect-more"
          : reasons.length
            ? "review-boundary"
            : oneMs !== null && oneMs >= timeMs
              ? "test-batching-or-typescript"
              : "benchmark";
      return {
        id: c.id,
        file: c.file,
        name: c.name,
        line: c.line,
        column: c.column,
        calls,
        hits,
        shares,
        fraction,
        timeMs,
        budgetUs,
        oneMs,
        groupedMs,
        reasons,
        action,
      };
    })
    .filter((c) => c.calls || c.hits.some((x) => x.inclusive))
    .sort(
      (a, b) =>
        Number(a.reasons.length > 0) - Number(b.reasons.length > 0) ||
        b.fraction - a.fraction ||
        b.timeMs - a.timeMs ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  return {
    schema: "rustbucket/opportunities-v1",
    host: meta.host,
    power: meta.power,
    cost,
    windows: profiles.map(({ hits, ...stats }, i) => ({
      ...stats,
      ms: runs[i].ms,
      cpuMs: runs[i].cpuMs,
    })),
    ranked,
  };
}
export function generate(meta, report) {
  const { scan, config, inputs } = meta;
  const plans = {};

  for (const row of report.ranked) {
    if (row.reasons.length) continue;
    const target = config.targets.find(
      (t) => t.file === row.file && t.name === row.name,
    );
    const adapter = "rb-" + row.id + ".mjs";
    const fixtures = "rb-" + row.id + ".json";
    assert.ok(!Object.hasOwn(scan.sources, adapter));
    const extra = [];
    if (target) {
      if (target.optimized) extra.push("optimized");
      if (target.binding) extra.push("split", "merge");
      if (target.prepare) extra.push("prepare");
      if (target.finish) extra.push("finish");
    }
    const js =
      "export { " +
      row.name +
      " as original } from " +
      JSON.stringify("./" + row.file) +
      ";\n" +
      (extra.length
        ? "export { " +
          extra.join(", ") +
          " } from " +
          JSON.stringify("./" + target.helpers) +
          ";\n"
        : "");
    const files = Object.keys(scan.sources).filter(
      (f) => !target?.binding || !f.startsWith(target.binding + "/"),
    );
    const plan = {
      schema: "rustbucket/decision-v1",
      component: row.id,
      adapter,
      fixtures,
      sources: files,
      binding: target?.binding ?? null,
      widths: target?.widths ?? [],
      optimized: target?.optimized ?? false,
      timeoutMs: config.timeoutMs,
    };
    const data = target
      ? inputs[target.fixtures]
      : { activation: [], workloads: [] };
    const ready = !!target && files.length <= 128;
    if (ready) validate(plan, data);
    plans[row.id] = {
      plan,
      js,
      data,
      ready,
      reason: ready
        ? "reviewed-fixtures"
        : target
          ? "scope-project"
          : "needs-fixtures",
    };
  }
  return plans;
}
const fmt = (x) => (x === null ? "—" : Number(x.toPrecision(4)).toString());
export function markdown(report, plans) {
  const lines = [
    "# Migration opportunities",
    "",
    "Host " +
      report.host.cpu +
      " · " +
      report.host.os +
      " " +
      report.host.arch +
      " · Node " +
      report.host.node +
      " · " +
      report.power +
      " power",
    "",
    ...(report.cost
      ? [
          "Numeric round-trip medians were " +
            [0, 1, 64]
              .map(
                (n) => fmt(report.cost[n].medianUs) + " µs (" + n + " values)",
              )
              .join(", ") +
            ".",
          "",
        ]
      : []),
    "",
    "Three V8 sampling runs and a separate call-count run. Listed percentages are medians of inclusive sample shares. Nested rows overlap. No routing changes.",
    "",
    "| Candidate | Inclusive | Self | Calls | Budget µs/call | Scalar proxy ms | Batch proxy ms | Next action |",
    "|---|---:|---:|---:|---:|---:|---:|---|",
  ];
  for (const c of report.ranked) {
    const plan = plans[c.id];
    lines.push(
      "| " +
        c.file +
        ":" +
        c.line +
        " · " +
        c.name +
        " | " +
        fmt(c.fraction * 100) +
        "% | " +
        fmt(
          100 * median(c.hits.map((h, i) => h.self / report.windows[i].total)),
        ) +
        "% | " +
        (c.calls ?? "—") +
        " | " +
        fmt(c.budgetUs) +
        " | " +
        fmt(c.oneMs) +
        " | " +
        fmt(c.groupedMs) +
        " | " +
        [c.action, ...c.reasons, plan?.reason, plan ? c.id : null]
          .filter(Boolean)
          .join(", ") +
        " |",
    );
  }
  lines.push(
    "",
    "The budget estimates all time under the sampled frame divided by calls. An eligible frame needs an exact coverage range and repeatable activity. Check independent expectations before benchmarking.",
    "",
    report.cost
      ? "Binding proxies apply measured numeric round-trip costs to one call at a time and groups of 64 independent calls. Neither estimates the actual port's computation."
      : "No native calibration supplied. Only the break-even time budget is available.",
    "",
  );
  return lines.join("\n");
}
