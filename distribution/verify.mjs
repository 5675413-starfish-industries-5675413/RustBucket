import { smoke, reportSmoke } from "../qualification/cli/installed.mjs";
import { verifyEconomics } from "../qualification/economics/installed.mjs";
import { verifySelector } from "../qualification/strategy/installed.mjs";
import { verifyPlans } from "../qualification/workload/installed.mjs";
import { verifyAdaptive } from "../qualification/adaptive/installed.mjs";
import { verifyBatch } from "../qualification/batch/installed.mjs";
import { verifyImplementation } from "../qualification/implementation/installed.mjs";
import { verifyBinding } from "../qualification/binding.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  realpathSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, delimiter, sep } from "node:path";
const pack = resolve(process.argv[2]);
const read = (p) => JSON.parse(readFileSync(p));
const metadata = read(join(pack, "pack.json"));
const tgz = join(pack, metadata.filename);
assert.equal(
  "sha512-" + createHash("sha512").update(readFileSync(tgz)).digest("base64"),
  metadata.integrity,
);
const cwd = realpathSync(mkdtempSync(join(tmpdir(), "rustbucket-install-")));
assert.ok(!cwd.startsWith(process.cwd() + sep));
console.log("Fresh installation", cwd);
const path = (name) => join(cwd, name);
writeFileSync(
  path("package.json"),
  JSON.stringify({ name: "isolated-consumer", private: true }),
);
const bin = path("node_modules/.bin");
const env = { ...process.env, PATH: bin + delimiter + process.env.PATH };
delete env.NODE_PATH;
delete env.NODE_OPTIONS;
function run(name, args, input = "") {
  return execFileSync(name, args, {
    cwd,
    env,
    input,
    stdio: ["pipe", "pipe", "inherit"],
    encoding: "utf8",
    timeout: 360000,
    maxBuffer: 4194304,
  });
}
run("npm", [
  "install",
  "--ignore-scripts",
  "--no-audit",
  "--no-fund",
  "--cache",
  path("cache"),
  tgz,
  "pnpm@10.28.0",
]);
const installed = path("node_modules/@rustbucket/migration");
assert.equal(realpathSync(installed), installed);
const manifest = read(join(installed, "package.json"));
assert.equal(manifest.version, metadata.version);
for (const [name, rel] of Object.entries(manifest.bin)) {
  assert.equal(realpathSync(join(bin, name)), join(installed, rel));
}
// Reject an altered receipt through the installed entrypoint before reading any hooks.
mkdirSync(path("untrusted"));
writeFileSync(path("untrusted/journey.json"), "{}");
assert.throws(
  () =>
    execFileSync("rustbucket-migrate", ["audit", "untrusted", "0".repeat(64)], {
      cwd,
      env,
      stdio: "pipe",
    }),
  (error) =>
    error.status === 1 &&
    error.stderr.toString().includes("journey pin mismatch"),
);
assert.equal(
  read(join(installed, "qualification/typedoc/recipe.json")).schema,
  "rustbucket/orchestration-v1",
);
// Exercise project discovery and shadowed bindings through the installed CLI.
mkdirSync(path("scope"));
writeFileSync(
  path("scope/index.js"),
  [
    "const fetch = x => x, require = x => x;",
    "fetch('local'); require('./local-only.js');",
    "throw new Error('inventory must never execute');",
  ].join("\n"),
);
writeFileSync(
  path("scope/main.js"),
  "fetch('remote'); require('./unresolved');",
);
writeFileSync(
  path("scope/package.json"),
  JSON.stringify({ main: "main.js", bin: "index.js" }),
);
const discovered = JSON.parse(
  run("rustbucket-assess", ["discover", "scope", "discovered"]),
);
assert.deepEqual(discovered.entries, ["index.js", "main.js"]);
const inventory = read(path("discovered/report.json")).report.inventory;
writeFileSync(
  path("scope-assessment.json"),
  JSON.stringify({
    schema: "rustbucket/assessment-config-v1",
    project: "scope",
    ...inventory,
    timeoutMs: 5000,
    maxBytes: 65536,
    checks: ["original", "replacement"].flatMap((stage) =>
      ["build", "test"].map((kind) => ({
        id: stage + "-" + kind,
        stage,
        kind,
        command: ["{node}", "--check", "main.js"],
        sources: inventory.sources,
      })),
    ),
  }),
);
run("rustbucket-assess", ["assess", "scope-assessment.json", "assessed"]);
const scoped = read(path("assessed/report.json")).report;
assert.deepEqual(
  scoped.imports.map((i) => i.specifier),
  ["./unresolved"],
);
assert.deepEqual(
  scoped.findings
    .filter((f) => f.kind === "runtime-boundary")
    .map((f) => [f.file, f.detail]),
  [["main.js", "fetch"]],
);
assert.equal(
  JSON.parse(run("rustbucket-assess", ["audit", "assessed"])).status,
  "audited",
);
const binding = verifyBinding(
  path("typed-consumer"),
  join(bin, "rustbucket-bind"),
  installed,
);
run(process.execPath, [
  join(installed, "examples/migration/decision/setup.mjs"),
  "typed-consumer",
]);
const screening = JSON.parse(
  run("rustbucket-decide", ["run", "typed-consumer/plan.json", "decision-run"]),
);
assert.equal(screening.launches, 72);
assert.deepEqual(
  JSON.parse(
    run("rustbucket-decide", ["audit", "decision-run", screening.indexSha256]),
  ),
  screening,
);
const opportunities = (...args) =>
  JSON.parse(run("rustbucket-opportunities", args));
run(process.execPath, [
  join(installed, "examples/migration/opportunity/setup.mjs"),
  "readings",
  "typed-consumer",
  "sensors",
]);
opportunities("scan", "sensors", "opportunity-scan");
opportunities("calibrate", "calibration");
const profile = opportunities(
  "profile",
  "sensors/profile.json",
  "sampled",
  "calibration",
);
assert.deepEqual(
  opportunities("audit", "sampled", profile.indexSha256),
  profile,
);
assert.equal(profile.ready.length, 1);
const [id] = profile.ready;
const linked = opportunities(
  "bench",
  "sampled",
  profile.indexSha256,
  id,
  "sensors",
  "experiment",
);
assert.equal(linked.launches, 72);
assert.deepEqual(
  opportunities(
    "link",
    "sampled",
    profile.indexSha256,
    id,
    "experiment/evidence",
    linked.indexSha256,
  ),
  linked,
);
const qualified = JSON.parse(run("rustbucket-qualify", ["evidence"]));
assert.equal(qualified.gate, "checked");
assert.equal(qualified.candidate.comparison.checked, 10206);
assert.equal(qualified.adoption.rollback, "passed");
assert.equal(
  JSON.parse(run("rustbucket-assess", ["audit", "evidence/checked"])).stage,
  "checked",
);
assert.equal(
  JSON.parse(run("rustbucket-http", ["audit", "evidence/candidate"]))
    .observations,
  14,
);
const events = run(
  "rustbucket-adopt",
  ["posts", "evidence/checked", "evidence/live"],
  "status\nenable\ndisable\nquit\n",
)
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s));
assert.deepEqual(
  events.filter((e) => e.event === "status").map((e) => e.owner),
  ["original", "candidate", "original"],
);
assert.equal(events.at(-1).hash, qualified.adoption.digest);
assert.ok(!existsSync(path("evidence/live/.rustbucket-owner")));
const target = {
  command: ["{node}", "{project}/sample.mjs"],
  sources: ["sample.mjs"],
};
writeFileSync(path("sample.mjs"), "console.log(process.argv[2].toUpperCase())");
writeFileSync(
  path("sample.json"),
  JSON.stringify({
    schema: "rustbucket/migration-cli-v1",
    project: ".",
    original: target,
    candidate: target,
    timeoutMs: 2000,
    maxBytes: 1024,
    obligations: ["output"],
    scenarios: [
      {
        id: "cli",
        covers: ["output"],
        files: {},
        steps: [
          {
            args: ["hello"],
            stdin: "",
            expect: { code: 0, stdout: "HELLO\n", stderr: "", files: {} },
          },
        ],
      },
    ],
  }),
);
for (const args of [
  ["record", "sample.json", "recorded"],
  ["check", "sample.json", "recorded", "compared"],
  ["audit", "compared"],
]) {
  assert.equal(JSON.parse(run("rustbucket-command", args)).observations, 1);
}
const implementation = verifyImplementation(cwd, env);
const batch = verifyBatch(cwd, env);
const adaptive = verifyAdaptive(cwd, env);
const selector = verifySelector(cwd, env);
const summary = {
  unified: { ...smoke(cwd, env, manifest), ...reportSmoke(cwd, env, selector) },
  selector,
  economics: verifyEconomics(cwd, env, selector),
  adaptive,
  launch: verifyPlans(cwd, env, adaptive),
  batch,
  implementation,
  schema: "rustbucket/install-v1",
  name: metadata.name,
  version: metadata.version,
  integrity: metadata.integrity,
  commands: Object.keys(manifest.bin),
  qualification: qualified,
  discovery: discovered,
  screening,
  opportunities: { profile, linked },
  binding,
};
const evidence = join(pack, "verified");
cpSync(path("evidence"), evidence, {
  recursive: true,
  filter: (src) =>
    !["app", "pnpm-store", "json-server.tar.gz"].includes(
      src.split(sep).at(-1),
    ),
});
writeFileSync(
  join(evidence, "install.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
writeFileSync(
  join(evidence, "restart.json"),
  JSON.stringify(events, null, 2) + "\n",
);
console.log(JSON.stringify(summary));
