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
  "discovery",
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
include("dist/distribution/scope.js");
include("dist/distribution/bind.js");
include("distribution/native.mjs");
include("distribution/cli/onboard.mjs");
include("distribution/cli/repository.mjs");
include("distribution/cli/partition.mjs");
include("distribution/cli/sequence.mjs");
include("distribution/cli/rehearse.mjs");
include("distribution/cli/probe.mjs");
include("docs/migration-sequence-v1.md");
include("distribution/cli/report.mjs");
include("docs/migration-cli-v1.md");
include("docs/migration-repository-v1.md");
for (const example of ["text-stats", "rustbucket"])
  include("examples/migration/" + example + "/migration.json");
include("distribution/orchestration.mjs");
include("docs/migration-implementation-v1.md");
for (const file of [
  "lower",
  "route",
  "differential",
  "algorithms",
  "kernels",
  "batch-route",
  "batch-test",
  "profile",
  "planner",
  "strategy",
  "workflow",
  "capture",
  "controls",
  "economics",
  "sample",
  "calibrate",
])
  include("distribution/implement/" + file + ".mjs");
for (const name of ["distance", "numeric", "text", "line", "dedent", "trim"])
  include("distribution/implement/" + name + ".rs.in");
include("docs/migration-batch-v1.md");
include("docs/migration-adaptive-v1.md");
include("docs/migration-workload-v1.md");
include("docs/migration-strategy-v1.md");
include("docs/migration-economics-v1.md");
include("examples/migration/economics/costs.json");
for (const f of ["adapter", "setup"])
  include("examples/migration/strategy/" + f + ".mjs");
include("docs/migration-orchestration-v1.md");
for (const name of [
  "recipe.json",
  "setup.mjs",
  "prepare.mjs",
  "verify.mjs",
  "contract.ts",
  "component.rs",
  "batch.mjs",
  "helpers.mjs",
  "workload.mjs",
  "bridge.mjs",
  "probe.mjs",
])
  include("qualification/typedoc/" + name);
for (const name of ["analyze", "measure", "protocol", "system"])
  include("distribution/decision/" + name + ".mjs");
for (const name of ["setup", "adapter"])
  include("examples/migration/decision/" + name + ".mjs");
include("docs/migration-decision-v1.md");
include("docs/migration-opportunity-v1.md");
for (const file of [
  "scan.mjs",
  "worker.mjs",
  "rank.mjs",
  "probe.ts",
  "probe.rs",
])
  include("distribution/opportunity/" + file);
include("examples/migration/opportunity/setup.mjs");
for (const name of [
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  "bridge.rs",
  "lib.rs",
  "index.mjs",
  "integrity.mjs",
  "platform.mjs",
  "build.mjs",
])
  include("distribution/binding/" + name);
for (const name of [
  "component.rs",
  "contract.ts",
  "consumer.mts",
  "original.ts",
  "verify.mjs",
])
  include("examples/migration/binding/" + name);
include("dist/tests/verification/compare.js");
for (const name of [
  "native",
  "binding",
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
// Keep checkout-only references outside the private runtime distribution.
const repoDocs =
  "https://github.com/5675413-starfish-industries-5675413/RustBucket/blob/main/docs/";
for (const guide of ["toolkit", "http"]) {
  const file = join(stage, "docs/migration-" + guide + "-v1.md");
  const original = readFileSync(file, "utf8");
  writeFileSync(
    file,
    original.replace(
      /\]\((MIGRATION_PRODUCT_PLAN|rust-anything-product-review)\.md\)/g,
      "](" + repoDocs + "$1.md)",
    ),
  );
}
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
