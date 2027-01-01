// Run on fresh copies of a completed study. The original evidence stays intact.
import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { json, here, cli } from "./common.mjs";
import { sha } from "../../distribution/decision/protocol.mjs";
const [study, app, pin, dir] = process.argv
  .slice(2)
  .map((v, i) => (i === 2 ? v : resolve(v)));
mkdirSync(dir);
const copy = join(dir, "evidence");
cpSync(join(study, "evidence"), copy, { recursive: true });
function check(command, args, ok) {
  const result = spawnSync(process.execPath, [command, ...args], {
    encoding: "utf8",
    timeout: 30000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, ok ? 0 : 1, result.stderr);
}
const audit = (ok) => check(join(here, "study.mjs"), ["audit", copy, pin], ok);
audit(true);
for (const file of [
  "metadata.json",
  "14.json",
  "cold.json",
  "report.json",
  "generated-suite.json",
  "rollback-suite.json",
  "pins.json",
  "probe.json",
]) {
  const p = join(copy, file),
    data = readFileSync(p);
  writeFileSync(p, "{}");
  audit(false);
  writeFileSync(p, data);
  console.log("rejected", file);
}
audit(true);
const bundle = join(dir, "bundle"),
  clone = join(dir, "app");
cpSync(join(study, "bundle"), bundle, {
  recursive: true,
  filter: (p) => !p.endsWith("/target"),
});
const { candidate, verified } = json(join(study, "pins.json"));
const meta = json(join(bundle, "candidate.json"));
for (const file of [meta.file, "dist/utils-common.js"]) {
  mkdirSync(dirname(join(clone, file)), { recursive: true });
  cpSync(join(app, file), join(clone, file));
}
const source = join(clone, meta.file);
const apply = (ok) =>
  check(cli, ["apply", clone, bundle, candidate, verified], ok);
for (const file of [
  "apply.patch",
  "escapeHtml/component.rs",
  "escapeRegExp/cases.json",
  "escapeHtml/binding/native.node",
  "verified.json",
]) {
  const p = join(bundle, file),
    data = readFileSync(p);
  writeFileSync(p, "corrupt");
  apply(false);
  assert.equal(sha(readFileSync(source)), meta.before);
  writeFileSync(p, data);
  console.log("rejected", file);
}
apply(true);
assert.equal(sha(readFileSync(source)), meta.after);
renameSync(join(bundle, "escapeHtml/binding"), join(dir, "offline"));
check(cli, ["rollback", clone, bundle, candidate], true);
assert.equal(sha(readFileSync(source)), meta.before);
console.log("restored with a missing addon");
