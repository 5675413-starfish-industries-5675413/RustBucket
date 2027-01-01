import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { digest } from "../../distribution/implement/profile.mjs";
import { auditWorkflow } from "../../distribution/implement/workflow.mjs";
const path = process.argv[2],
  root = process.argv[3];
const bytes = readFileSync(path);
auditWorkflow(path, digest(bytes));
assert.throws(() => auditWorkflow(path, "0".repeat(64)), /digest mismatch/);
const rejects = [];
for (const [name, alter] of Object.entries({
  missing: (r) => r.jobs[0].train.pop(),
  changedChoice: (r) => (r.jobs[0].lock.candidate = "other"),
  order: (r) => r.jobs[0].validate.reverse(),
  rollback: (r) => (r.jobs[0].rollback.output = "0".repeat(64)),
  mismatch: (r) => (r.jobs[0].train[0].result.files = 0),
  fakeDispatch: (r) => r.jobs[0].validate[0].native++,
  tests: (r) => r.tests.restored.passed--,
  reused: (r) => (r.jobs[0].spec.inputs.train = r.jobs[0].spec.inputs.validate),
  decision: (r) => (r.jobs[0].decision.selected = "other"),
  power: (r) => (r.jobs[0].validate[1].power = "changed"),
})) {
  const report = JSON.parse(bytes);
  alter(report);
  const data = JSON.stringify(report),
    file = join(root, "invalid-" + name + ".json");
  writeFileSync(file, data, { flag: "wx" });
  assert.throws(() => auditWorkflow(file, digest(data)));
  rejects.push(name);
}
console.log(JSON.stringify({ badPin: true, rejected: rejects }));
