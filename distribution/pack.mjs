import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import assert from "node:assert/strict";

const out = resolve(process.argv[2]);
mkdirSync(dirname(out), { recursive: true });
mkdirSync(out);
const stage = join(out, "package");
const manifest = JSON.parse(readFileSync("distribution/package.json"));
function include(source, dest = source) {
  const path = join(stage, dest);
  mkdirSync(dirname(path), { recursive: true });
  if (Object.values(manifest.bin).includes(dest)) {
    writeFileSync(path, "#!/usr/bin/env node\n" + readFileSync(source, "utf8"));
    chmodSync(path, 0o755);
  } else copyFileSync(source, path);
}
include("distribution/package.json", "package.json");
include("distribution/package-lock.json", "npm-shrinkwrap.json");
include("distribution/README.md", "README.md");
include("LICENSE");
include("qualification/json-server/LICENSE.upstream");
for (const file of Object.values(manifest.bin)) include(file);
for (const name of [
  "assessment",
  "adoption",
  "config",
  "front-door",
  "handoff",
  "http-config",
  "http-process",
  "http-runner",
  "process",
  "runner",
])
  include("dist/scripts/migration/" + name + ".js");
include("dist/tests/verification/compare.js");
for (const name of [
  "toolkit",
  "http",
  "assessment",
  "adoption",
  "qualification",
])
  include("docs/migration-" + name + "-v1.md");
for (const name of [
  "adapter-test.mjs",
  "compare.mjs",
  "enable.mjs",
  "matcher.mjs",
  "server.mjs",
  "inspect.mjs",
  "scenario.mjs",
  "native/Cargo.toml",
  "native/Cargo.lock",
  "native/src/lib.rs",
])
  include("qualification/json-server/" + name);
const [info] = JSON.parse(
  execFileSync(
    "npm",
    ["pack", "--ignore-scripts", "--json", "--pack-destination", out],
    { cwd: stage, encoding: "utf8" },
  ),
);
assert.equal(info.name, manifest.name);
assert.ok(
  info.files.every(
    (x) => !x.path.includes("node_modules/") && !x.path.endsWith(".node"),
  ),
);
writeFileSync(join(out, "pack.json"), JSON.stringify(info, null, 2) + "\n");
console.log(join(out, info.filename));
