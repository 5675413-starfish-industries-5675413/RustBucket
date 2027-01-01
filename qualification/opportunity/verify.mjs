// Exercise discovery without target names before handing over independent fixtures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const [kind, source, calibration, destination] = process.argv.slice(2);
const out = resolve(destination);
mkdirSync(out);
const path = (name) => join(out, name);
const load = (name) => JSON.parse(readFileSync(path(name)));
const cli = (...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ["distribution/opportunity/cli.mjs", ...args],
      { encoding: "utf8", timeout: 960000 },
    ),
  );
const project = path("project");
execFileSync(process.execPath, [
  "examples/migration/opportunity/setup.mjs",
  kind,
  source,
  project,
]);
const scan = cli("scan", project, path("static"));
const reviewed = load("project/profile.json");
const config = path("project/blind.json");
writeFileSync(config, JSON.stringify({ ...reviewed, targets: [] }) + "\n");
const blind = cli("profile", config, path("discovery"), calibration);
assert.equal(blind.ready.length, 0);
const [first] = load("discovery/report.json").ranked;
assert.equal(first.file, reviewed.targets[0].file);
assert.equal(first.name, reviewed.targets[0].name);
assert.equal(first.plan, "needs-fixtures");
const profile = cli(
  "profile",
  path("project/profile.json"),
  path("profile"),
  calibration,
);
assert.deepEqual(profile.ready, [first.id]);
assert.deepEqual(cli("audit", path("profile"), profile.indexSha256), profile);
const decision = cli(
  "bench",
  path("profile"),
  profile.indexSha256,
  first.id,
  project,
  path("check"),
);
assert.deepEqual(
  cli(
    "link",
    path("profile"),
    profile.indexSha256,
    first.id,
    path("check/evidence"),
    decision.indexSha256,
  ),
  decision,
);
assert.equal(decision.launches, kind === "readings" ? 72 : 24);
const summary = { scan, blind, profile, decision };
writeFileSync(path("receipt.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary));
