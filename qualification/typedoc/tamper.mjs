// Use a new output directory. Never mutate the qualified study.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const [source, pin, out] = process.argv.slice(2);
mkdirSync(out);
const copy = join(out, "evidence");
cpSync(source, copy, {
  recursive: true,
  filter: (file) => !file.endsWith("/benchmark/project"),
});
function audit() {
  const r = spawnSync(
    process.execPath,
    [
      resolve(import.meta.dirname, "../../distribution/orchestrate.mjs"),
      "audit",
      copy,
      pin,
    ],
    { encoding: "utf8", timeout: 30000 },
  );
  if (r.error) throw r.error;
  return r;
}
const good = audit();
assert.equal(good.status, 0, good.stderr);
for (const name of [
  "journey.json",
  "proposal.json",
  "adoption.json",
  "rollback.json",
  "library/scan.json",
  "blind/coverage.json",
  "reviewed/cpu-1.json",
  "benchmark/evidence/report.json",
]) {
  const file = join(copy, name);
  const original = readFileSync(file);
  writeFileSync(file, "{}\n");
  try {
    const result = audit();
    assert.equal(result.status, 1, "accepted changed " + name);
    assert.ok(result.stderr.length);
    console.log("rejected", name);
  } finally {
    writeFileSync(file, original);
  }
}
assert.equal(audit().status, 0);
