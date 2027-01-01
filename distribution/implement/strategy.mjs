import assert from "node:assert/strict";
export const protocol = {
  schema: "rustbucket/selection-v1",
  train: 10,
  validate: 20,
  ratio: 0.9,
  tail: 1.05,
  wins: { train: 9, validate: 17 },
};
const sorted = (a) => a.toSorted((a, b) => a - b);
const median = (a) => {
  const v = sorted(a);
  return (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};
const p95 = (a) => sorted(a)[Math.ceil(0.95 * a.length) - 1];
export function schedule(modes, phase) {
  assert.ok(["train", "validate"].includes(phase));
  assert.ok(
    modes.length >= 2 &&
      modes.length <= 5 &&
      modes[0] === "original" &&
      new Set(modes).size === modes.length,
  );
  const order = [0, 1, 4, 2, 3].filter((i) => i < modes.length);
  const result = [];
  for (let block = -1; block < protocol[phase]; block++) {
    const group = order.map(
      (i) => modes[(i + Math.max(block, 0)) % modes.length],
    );
    if (Math.floor(Math.max(block, 0) / modes.length) % 2) group.reverse();
    for (const mode of group) result.push({ phase, block, mode });
  }
  return result;
}
export function compare(target, base, phase) {
  assert.ok(["train", "validate"].includes(phase));
  assert.ok(target.length === protocol[phase] && base.length === target.length);
  for (const v of [...target, ...base])
    assert.ok(Number.isSafeInteger(v) && v > 0);
  const ratios = target.map((x, i) => x / base[i]);
  const wins = ratios.filter((x) => x < 1).length,
    ratio = median(ratios),
    tail = p95(target) / p95(base);
  return {
    ratio,
    wins,
    tail,
    pass:
      ratio <= protocol.ratio &&
      wins >= protocol.wins[phase] &&
      tail <= protocol.tail,
  };
}
export function rank(job, rows, phase) {
  const { modes, setupNs, horizon } = job,
    slots = schedule(modes, phase);
  assert.equal(slots.length, rows.length, "incomplete comparison");
  assert.ok(
    Number.isSafeInteger(setupNs) &&
      setupNs >= 0 &&
      Number.isSafeInteger(horizon) &&
      horizon > 0,
  );
  const times = Object.fromEntries(modes.map((m) => [m, []]));
  let reference;
  for (const [i, row] of rows.entries()) {
    const slot = slots[i];
    assert.deepEqual(row.slot, slot, "unmatched trial");
    assert.ok(Number.isSafeInteger(row.ns) && row.ns > 0);
    assert.match(row.output, /^[a-f0-9]{64}$/);
    reference ??= row.output;
    assert.equal(row.output, reference, "output disagreement");
    for (const key of ["native", "js", "loads"])
      assert.ok(Number.isSafeInteger(row[key]) && row[key] >= 0);
    assert.equal(row.native > 0, row.loads > 0, "unverified activation");
    if (["original", "js", "off"].includes(slot.mode))
      assert.equal(row.native, 0);
    if (slot.mode === "original") assert.equal(row.js, 0);
    if (slot.block >= 0) times[slot.mode].push(row.ns);
  }
  const costs = {};
  for (const mode of modes) {
    const values = times[mode],
      center = median(values),
      saving = median(times.original) - center;
    const compared = { original: compare(values, times.original, phase) };
    const native = !["original", "js", "off"].includes(mode);
    if (native) compared[modes[1]] = compare(values, times[modes[1]], phase);
    const proven = rows
      .filter((r) => r.slot.mode === mode)
      .every((r) => (native ? r.native > 0 : r.js > 0));
    const payback = saving > 0 ? Math.ceil(setupNs / saving) : null;
    const eligible =
      mode !== "original" &&
      mode !== "off" &&
      proven &&
      Object.values(compared).every((c) => c.pass) &&
      payback !== null &&
      payback <= horizon;
    costs[mode] = {
      medianNs: center,
      p95Ns: p95(values),
      payback,
      compared,
      proven,
      eligible,
    };
  }
  const ranking = modes
    .filter((m) => costs[m].eligible)
    .sort((a, b) => costs[a].medianNs - costs[b].medianNs);
  return { output: reference, costs, ranking };
}
export function select(job, train) {
  const evidence = rank(job, train, "train");
  return { candidate: evidence.ranking[0] ?? "original", evidence };
}
export function decide(job, train, validate, locked) {
  assert.notEqual(job.inputs.train, job.inputs.validate, "reused holdout");
  assert.deepEqual(select(job, train), locked, "training decision drift");
  const evidence = rank(job, validate, "validate");
  const mode = locked.candidate;
  const selected = evidence.costs[mode].eligible ? mode : "original";
  return {
    candidate: mode,
    selected,
    reason:
      mode === "original"
        ? "no-training-winner"
        : selected === "original"
          ? "validation-veto"
          : "qualified-pilot",
    evidence,
  };
}
