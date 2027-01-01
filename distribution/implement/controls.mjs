import assert from "node:assert/strict";
import { availableParallelism, loadavg } from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { host, digest } from "./profile.mjs";
import { power } from "../decision/system.mjs";

const sys = (path) => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
};
function cpuTemperature() {
  try {
    const readings = [];
    for (const zone of readdirSync("/sys/class/thermal").filter((s) =>
      /^thermal_zone\d+$/.test(s),
    )) {
      const prefix = "/sys/class/thermal/" + zone + "/";
      if (
        !/^(x86_pkg_temp|cpu[-_]thermal|cpu[-_]temp)$/i.test(
          sys(prefix + "type"),
        )
      )
        continue;
      const raw = sys(prefix + "temp");
      if (!/^\d+$/.test(raw) || Number(raw) <= 0) return null;
      readings.push(Number(raw) / 1000);
    }
    return readings.length ? Math.max(...readings) : null;
  } catch {
    return null;
  }
}
export const targetId = (machine, parallel) =>
  digest(JSON.stringify([machine, parallel]));
export function sample() {
  const machine = host(),
    parallel = availableParallelism();
  return {
    target: targetId(machine, parallel),
    parallel,
    ci: Boolean(process.env.CI || process.env.GITHUB_ACTIONS),
    power: power(),
    performance:
      process.platform === "linux" &&
      machine[4] > 0 &&
      Array.from({ length: machine[4] }, (_, i) =>
        sys("/sys/devices/system/cpu/cpu" + i + "/cpufreq/scaling_governor"),
      ).every((x) => x === "performance"),
    temperatureC: cpuTemperature(),
    loadPerCore: loadavg()[0] / parallel,
  };
}
export function issues(machine, s) {
  const reasons = [];
  if (machine[0] !== "linux" || machine[1] !== "x64")
    reasons.push("linux-x64-required");
  if (s.ci !== false) reasons.push("ci");
  if (s.power !== "AC") reasons.push("ac-unverified");
  if (
    !Number.isSafeInteger(s.parallel) ||
    s.parallel <= 0 ||
    s.parallel !== machine[4]
  )
    reasons.push("restricted-cpus");
  if (s.performance !== true) reasons.push("governor-unverified");
  if (
    !Number.isFinite(s.temperatureC) ||
    s.temperatureC <= 0 ||
    s.temperatureC > 80
  )
    reasons.push("temperature-unverified-or-high");
  if (
    !Number.isFinite(s.loadPerCore) ||
    s.loadPerCore < 0 ||
    s.loadPerCore > 0.5
  )
    reasons.push("load-unverified-or-high");
  if (s.target !== targetId(machine, s.parallel)) reasons.push("target-drift");
  return reasons;
}
export function preflight() {
  const machine = host(),
    reading = sample();
  return { machine, reading, issues: issues(machine, reading) };
}
export function check(machine, source, target, s) {
  assert.equal(s.power, source, "power changed");
  assert.equal(s.target, targetId(machine, s.parallel), "host changed");
  if (target !== null) {
    assert.equal(s.target, target, "target mismatch");
    const reasons = issues(machine, s);
    assert.equal(
      reasons.length,
      0,
      "controlled environment rejected: " + reasons.join(", "),
    );
  }
}
export function auditControls(report) {
  const c = report.controls;
  if (!c) return false;
  assert.equal(c.schema, "rustbucket/controls-v1");
  assert.equal(c.dedicated, c.target !== null);
  assert.ok(Number.isSafeInteger(c.elapsedNs) && c.elapsedNs > 0);
  assert.equal(c.calibration.length, report.exports.length * 12 + 1);
  const rows = report.jobs.flatMap((j) => [
    ...j.train,
    ...j.validate,
    j.rollback,
    ...(j.observation ? [j.observation] : []),
  ]);
  for (const s of [
    c.start,
    ...c.calibration,
    ...rows.flatMap((r) => [r.before, r.after]),
    c.end,
  ]) {
    check(report.machine, report.power, c.target, s);
    assert.equal(s.target, c.start.target);
  }
  assert.ok(
    c.elapsedNs >= rows.reduce((t, r) => t + r.ns, 0),
    "invalid elapsed time",
  );
  return c.dedicated;
}
