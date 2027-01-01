import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
export const plan = JSON.parse(
  readFileSync(new URL("./plan.json", import.meta.url)),
);
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const hash = (x) => sha(JSON.stringify(x));
export const owners = ["typescript", "rust"];
export function order(i) {
  return i % 2 ? [...owners].reverse() : owners;
}
export function jobs(i) {
  return plan.orders[i % plan.orders.length];
}
export function replay() {
  const lines = [],
    output = [];
  for (let i = 0; i < plan.replayLines; i++) {
    const start = (i % 400) / 2;
    const line = [
      "[Parsed_blackdetect_0 @ 0xc11] black_start:" +
        start +
        " black_end:" +
        (start + 0.5) +
        " black_duration:0.5",
      "[Parsed_silencedetect_0 @ 0xc12] silence_end: " +
        (start + 0.5) +
        " | silence_duration: 0.5",
      "  Metadata:",
      "[Parsed_silencedetect_0 @ 0xc12] silence_start: " + start,
      "Stream mapping:",
      "    encoder         : Lavc63.24.100 pcm_s16le",
      "[Parsed_blackdetect_1 @ 0x30] black_start:3 black_end:2 black_duration:0",
      "Output #0, null, to 'pipe:'",
    ][i % 8];
    lines.push(line);
    output.push(i % 8 < 2 ? { start, end: start + 0.5 } : null);
  }
  return { lines, digest: hash(output) };
}
const replayDigest = replay().digest;
export function expected(profile) {
  const pairs = profile.intervals;
  if (profile.bounding) return pairs;
  const cuts = [0, ...pairs.map(([a, b]) => (a + b) / 2), profile.duration];
  return cuts.slice(1).map((b, i) => [cuts[i], b]);
}
export function checkRow(row, id, owner, profiles) {
  assert.equal(row.id, id);
  const rust = owner === "rust";
  assert.ok(
    Number.isFinite(row.ms) &&
      row.ms > 0 &&
      Number.isFinite(row.mainCpu) &&
      row.mainCpu >= 0,
    "timing",
  );
  assert.equal(row.skips, 0);
  assert.ok(Number.isSafeInteger(row.calls));
  if (id === "replay") {
    assert.equal(row.calls, rust ? plan.replayLines : 0);
    assert.equal(row.digest, replayDigest);
    return;
  }
  const p = profiles.find((x) => x.id === id);
  assert.ok(
    rust ? row.calls >= p.intervals.length + 1 : row.calls === 0,
    "dispatch",
  );
  assert.ok(
    Number.isFinite(row.ffCpu) &&
      row.ffCpu > 0 &&
      Number.isFinite(row.rss) &&
      row.rss > 0 &&
      Number.isFinite(row.lag) &&
      row.lag >= 0 &&
      row.samples >= 2,
    "resource metrics",
  );
  assert.equal(row.progress[0], 0);
  assert.equal(row.progress.at(-1), 1);
  assert.ok(
    row.progress.every(
      (v, i) =>
        Number.isFinite(v) &&
        v >= 0 &&
        v <= 1 &&
        (!i || v >= row.progress[i - 1]),
    ),
  );
  const target = expected(p);
  assert.equal(row.segments.length, target.length, id + " segment count");
  target.forEach(([a, b], i) => {
    const { start, end } = row.segments[i];
    assert.ok(
      Number.isFinite(start) &&
        Number.isFinite(end) &&
        Math.abs(start - a) < 1e-6 &&
        Math.abs(end - b) < 1e-6,
      id + " segment " + i,
    );
  });
}
export function checkTrial(t, index, owner, profiles) {
  assert.equal(t.index, index);
  assert.equal(t.owner, owner);
  assert.equal(t.electron, "45.0.0");
  assert.equal(t.node, "24.22.0");
  for (const state of [t.initial, t.after]) {
    assert.equal(state.owner, owner);
    assert.equal(state.reason, owner === "rust" ? "verified" : "default");
    assert.equal(state.skipped, 0);
  }
  assert.equal(t.initial.calls, 0);
  assert.equal(t.initial.checked, owner === "rust" ? 5 : 0);
  for (const [rows, n] of [
    [t.warm, plan.warmups],
    [t.rows, plan.trials],
  ]) {
    const ids = [
      ...Array.from({ length: n }, () => jobs(index)).flat(),
      ...Array(n).fill("replay"),
    ];
    assert.equal(rows.length, ids.length);
    rows.forEach((r, i) => checkRow(r, ids[i], owner, profiles));
  }
  assert.equal(
    t.after.calls,
    [...t.warm, ...t.rows].reduce((acc, r) => acc + r.calls, 0),
  );
  checkRow(t.rollback, jobs(index)[0], "typescript", profiles);
  assert.equal(t.final.owner, "typescript");
  assert.equal(t.final.calls, t.after.calls);
  assert.equal(t.final.reason, "disabled");
  assert.equal(t.final.skipped, 0);
}
export function median(xs) {
  const a = [...xs].sort((a, b) => a - b),
    m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const p95 = (xs) =>
  [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1];
export function metrics(a, b) {
  const controls = a.map(median),
    candidates = b.map(median);
  const ratios = controls.map((x, i) => candidates[i] / x);
  return {
    ts: median(controls),
    rust: median(candidates),
    paired: median(ratios),
    range: [Math.min(...ratios), Math.max(...ratios)],
    wins: ratios.filter((x) => x < 1).length,
    p95ts: p95(a.flat()),
    p95rust: p95(b.flat()),
    ratios,
  };
}
export function screen(r) {
  return (
    r.ms.paired <= plan.candidateMaxRatio &&
    r.ms.wins >= plan.minimumWins &&
    r.ms.p95rust <= r.ms.p95ts * plan.tailMaxRatio &&
    r.cpu.paired <= plan.cpuMaxRatio &&
    r.rss.rust <= r.rss.ts + plan.rssExtraMiB &&
    r.timer.p95rust <= r.timer.p95ts + plan.lagExtraMs
  );
}
export function report(trials, profiles, pilot = false) {
  const pairs = pilot ? 1 : plan.pairs;
  assert.equal(trials.length, pairs * 2);
  const byOwner = { typescript: [], rust: [] };
  const digests = new Map();
  for (let i = 0; i < pairs; i++)
    for (const [j, owner] of order(i).entries()) {
      const t = trials[i * 2 + j];
      checkTrial(t, i, owner, profiles);
      for (const row of [...t.rows, ...t.warm, t.rollback]) {
        if (row.id === "replay") continue;
        const d = hash(row.segments);
        if (!digests.has(row.id)) digests.set(row.id, d);
        assert.equal(d, digests.get(row.id), "ordered segment drift");
      }
      byOwner[owner].push(t.rows);
    }
  const stats = {};
  for (const id of [...jobs(0), "replay"]) {
    const calc = (fn) =>
      metrics(
        ...owners.map((o) =>
          byOwner[o].map((rows) => rows.filter((r) => r.id === id).map(fn)),
        ),
      );
    const r = { ms: calc((x) => x.ms), mainCpu: calc((x) => x.mainCpu) };
    if (id !== "replay") {
      r.ffCpu = calc((x) => x.ffCpu);
      r.cpu = calc((x) => x.mainCpu + x.ffCpu);
      r.rss = calc((x) => x.rss / 1048576);
      const lag = owners.map((o) =>
        byOwner[o].flatMap((rows) =>
          rows.filter((x) => x.id === id).map((x) => x.lag),
        ),
      );
      r.timer = { p95ts: p95(lag[0]), p95rust: p95(lag[1]) };
      r.screen = screen(r);
    }
    stats[id] = r;
  }
  return {
    pairs,
    stats,
    outputs: Object.fromEntries(digests),
    decision: pilot
      ? "pilot-only"
      : plan.primary.every((id) => stats[id].screen)
        ? "investigate-rust"
        : "retain-typescript",
  };
}
