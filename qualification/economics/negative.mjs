import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { auditWorkflow } from "../../distribution/implement/workflow.mjs";
import { digest } from "../../distribution/implement/profile.mjs";
import { replay } from "../../distribution/implement/economics.mjs";
const base = process.argv[2],
  cost = process.argv[3];
const dir = mkdtempSync(join(tmpdir(), "controls-negative-"));
const usage = join(base, "usage-typedoc");
const file = join(base, "typedoc/evidence.json");
const capture = join(usage, "session/capture.json");
const result = join(usage, "economics.json");
const json = (f) => JSON.parse(readFileSync(f));
const pins = json(join(usage, "summary.json"));
const rejected = [];
const save = (name, data) => {
  const path = join(dir, name);
  const bytes = JSON.stringify(data);
  writeFileSync(path, bytes, { flag: "wx" });
  return [path, digest(bytes)];
};
try {
  const args = [file, pins.receipt, capture, pins.capture, cost, pins.costs];
  assert.ok(replay(result, pins.economics, ...args).verified);
  for (const [name, change] of Object.entries({
    missingSample: (r) => delete r.jobs[0].train[0].before,
    partialCalibration: (r) => r.controls.calibration.pop(),
    wrongTarget: (r) => (r.jobs[0].validate[1].after.target = "0".repeat(64)),
    spoofDedicated: (r) => {
      r.controls.dedicated = true;
      r.controls.target = r.controls.start.target;
    },
    invalidClock: (r) => (r.controls.elapsedNs = 1),
    powerDrift: (r) => (r.jobs[1].rollback.after.power = "AC"),
  })) {
    const r = json(file);
    change(r);
    const pair = save(name, r);
    assert.throws(() => auditWorkflow(...pair));
    rejected.push(name);
  }
  for (const [name, change] of Object.entries({
    changedCosts: (r) => (r.jobs[1].options.workload.cost.maintenanceUsd = 0),
    falseBreakEven: (r) => (r.jobs[1].options.workload.vsJs.breakEvenRuns = 1),
    unauthorizedRoute: (r) => (r.jobs[1].selected = "workload"),
    fakeVolume: (r) => (r.jobs[1].projected = 1e9),
  })) {
    const r = json(result);
    change(r);
    const pair = save(name, r);
    assert.throws(() => replay(...pair, ...args), /economic decision drift/);
    rejected.push(name);
  }
  console.log(JSON.stringify({ rejected }));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
