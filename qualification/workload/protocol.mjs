import assert from "node:assert/strict";
export const docModes = ["original", "js", "auto", "adaptive", "planned"];
export const sqlModes = ["original", "off", "lazy", "adaptive", "planned"];
export const jobs = {
  clean: 0,
  single: 1,
  mixed: 16,
  bulk: 48,
  short: null,
  report: null,
};
export const protocol = {
  schema: "rustbucket/workload-study-v1",
  jobs,
  docModes,
  sqlModes,
  blocks: 20,
  ratio: 0.9,
  wins: 17,
  tail: 1.05,
};
export function schedule() {
  const slots = [],
    names = Object.keys(jobs);
  for (let block = -1; block < 20; block++) {
    const cycle = Math.max(0, block);
    for (let j = 0; j < names.length; j++) {
      const job = names[(j + cycle) % names.length],
        modes = jobs[job] === null ? sqlModes : docModes;
      const order = [0, 1, 4, 2, 3].map(
        (i) => modes[(i + cycle + names.indexOf(job)) % 5],
      );
      if (cycle % 10 >= 5) order.reverse();
      for (const arm of order) slots.push({ job, arm, block });
    }
  }
  return slots;
}
export function sameResult(r) {
  return [r.status, r.stdout, r.stderr, r.render?.digest ?? r.output];
}
export function check(r, slot, meta) {
  assert.deepEqual(r.slot, slot);
  const { job, arm } = slot,
    sql = jobs[job] === null;
  assert.equal(r.before, meta.source);
  assert.equal(r.after, meta.source);
  assert.ok(Number.isSafeInteger(r.ns) && r.ns > 0 && r.end >= r.start);
  assert.equal(r.status, 0);
  for (const digest of sameResult(r).slice(1))
    assert.match(digest, /^[a-f0-9]{64}$/);
  if (!sql)
    assert.ok(
      r.render.pages === 4 &&
        r.start <= r.render.stamp &&
        r.render.stamp <= r.end,
    );
  const mode = arm === "planned" ? meta.plans[job].mode : arm;
  assert.equal(r.mode, mode);
  const enabled = !["original", "off", "rollback"].includes(mode);
  assert.equal(r.preload, enabled);
  assert.equal(r.trace.length, enabled ? (sql ? 1 : 2) : 0);
  if (!enabled) return;
  const states = r.trace.flatMap((row) => Object.values(row));
  const sum = (k) => states.reduce((v, s) => v + s[k], 0);
  for (const s of states) {
    assert.ok(s.mode === mode && !s.disabled && !s.unavailable && !s.fallback);
    for (const k of ["loads", "calls", "native", "js", "work", "small"])
      assert.ok(Number.isSafeInteger(s[k]) && s[k] >= 0);
  }
  if (sql) {
    if (mode === "lazy") assert.ok(sum("native") > 0);
    if (mode === "adaptive") assert.ok(sum("small") > 0 && sum("native") === 0);
  } else {
    assert.equal(sum("js") + sum("native"), 491 * jobs[job]);
    if (["adaptive", "js"].includes(mode)) assert.equal(sum("native"), 0);
    if (mode === "workload")
      assert.ok(sum("js") > 0 && sum("native") > 0 && sum("loads") === 1);
  }
}
const sorted = (a) => a.toSorted((x, y) => x - y);
const median = (a) => (sorted(a)[9] + sorted(a)[10]) / 2;
export function compare(values, base) {
  assert.ok(values.length === 20 && base.length === 20);
  const ratios = values.map((v, i) => v / base[i]);
  const ratio = median(ratios),
    wins = ratios.filter((v) => v < 1).length,
    tail = sorted(values)[18] / sorted(base)[18];
  return {
    ratio,
    wins,
    tail,
    pass:
      ratio <= protocol.ratio && wins >= protocol.wins && tail <= protocol.tail,
  };
}
export function analyze(meta, records) {
  assert.deepEqual(meta.protocol, protocol);
  const slots = schedule(),
    summary = {},
    reference = {};
  assert.equal(slots.length, records.length);
  records.forEach((r, i) => {
    check(r, slots[i], meta);
    reference[r.slot.job] ??= sameResult(r);
    assert.deepEqual(sameResult(r), reference[r.slot.job]);
  });
  for (const [job, count] of Object.entries(jobs)) {
    const modes = count === null ? sqlModes : docModes;
    const runs = (arm) =>
      records.filter(
        (r) => r.slot.job === job && r.slot.block >= 0 && r.slot.arm === arm,
      );
    const times = (arm) => runs(arm).map((r) => r.ns / 1e6);
    const planned = times("planned");
    const comparisons = Object.fromEntries(
      modes.map((arm) => [
        arm,
        { ms: median(times(arm)), ...compare(planned, times(arm)) },
      ]),
    );
    const routed = meta.plans[job].mode === "workload";
    const benefit =
      routed &&
      comparisons.original.pass &&
      comparisons[count === null ? "off" : "js"].pass &&
      comparisons.adaptive.pass;
    summary[job] = {
      routed,
      comparisons,
      decision: benefit ? "pilot-only" : "retain-typescript",
    };
  }
  return summary;
}
