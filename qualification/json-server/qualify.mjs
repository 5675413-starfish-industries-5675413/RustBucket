import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  copyFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { assessProject } from "../../dist/scripts/migration/assessment.js";
import {
  createHandoff,
  decisionTemplate,
  verifyProject,
  migrationStatus,
  auditStatus,
} from "../../dist/scripts/migration/handoff.js";
import { runHttp } from "../../dist/scripts/migration/http-runner.js";
import { contract, exercise } from "./scenario.mjs";

const revision = "89a34a44b7a6a5311dc84f3b8a1b8b45c0905aea";
const expected =
  "a318787b10ffda614c946f4d97d5f2a1c1c19e5da1b350ee4317f34d89b2ef52";
const dir = fileURLToPath(new URL(".", import.meta.url));
assert.equal(process.argv.length, 3, "Usage: rustbucket-qualify NEW_DIRECTORY");
assert.equal(process.version, "v26.13.1");
const root = resolve(process.argv[2]);
mkdirSync(root, { mode: 0o700 });
const project = join(root, "app");
mkdirSync(project);
const path = (name) => join(root, name);
const file = (name) => join(project, name);
const save = (p, v) =>
  writeFileSync(p, JSON.stringify(v, null, 2) + "\n", { flag: "wx" });
const hash = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
function run(bin, args) {
  return execFileSync(bin, args, {
    cwd: project,
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 4194304,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}
const pnpm = run("pnpm", ["--version"]);
assert.equal(pnpm, "10.28.0");
const rust = (tool) => run("rustup", ["which", "--toolchain", "1.100.0", tool]);
const cargo = rust("cargo"),
  rustc = rust("rustc");
const archive = path("json-server.tar.gz");
run("curl", [
  "-fsSL",
  "--retry",
  "2",
  "https://codeload.github.com/typicode/json-server/tar.gz/" + revision,
  "-o",
  archive,
]);
assert.equal(hash(archive), expected, "Upstream archive drift");
run("tar", ["-xzf", archive, "--strip-components=1"]);
const originals = readdirSync(project, { recursive: true, withFileTypes: true })
  .filter((x) => x.isFile())
  .map((x) => join(x.parentPath, x.name).slice(project.length + 1))
  .sort();
const snapshot = () =>
  Object.fromEntries(originals.map((p) => [p, hash(file(p))]));
const before = snapshot();
save(path("upstream.json"), { revision, archive: expected, files: before });
const tests = originals.filter((p) => p.endsWith(".test.ts"));
assert.equal(tests.length, 6);
const sources = originals.filter(
  (p) => p.endsWith(".ts") && !tests.includes(p),
);
const target = join(project, "bridge");
mkdirSync(target);
const shared = ["server.mjs", "inspect.mjs", "adapter-test.mjs"];
const native = [
  "matcher.mjs",
  "enable.mjs",
  "compare.mjs",
  "native/Cargo.lock",
  "native/Cargo.toml",
  "native/src/lib.rs",
];
mkdirSync(join(target, "native/src"), { recursive: true });
for (const name of [...shared, ...native])
  copyFileSync(join(dir, name), join(target, name));
writeFileSync(
  path("install.log"),
  run("pnpm", [
    "install",
    "--frozen-lockfile",
    "--ignore-scripts",
    "--store-dir",
    path("pnpm-store"),
  ]),
);
const inputs = [
  ...sources,
  ...tests,
  "tsconfig.json",
  "pnpm-lock.yaml",
  "package.json",
  "public/test.html",
  "views/index.html",
  ...shared.map((x) => "bridge/" + x),
];
const rustInputs = native.map((x) => "bridge/" + x);
const outputs = sources.map((x) =>
  x.replace(/^src\//, "lib/").replace(/\.ts$/, ".js"),
);
const binary = "bridge/matcher.node";
const original = [...inputs, ...outputs];
const replacement = [...original, ...rustInputs, binary];
const verification = file("migration.json");
save(verification, contract(original, replacement));
const checks = [];
const add = (id, stage, kind, command, sources) =>
  checks.push({ id, stage, kind, command, sources });
const node = "{node}",
  hook = ["--import", "./bridge/enable.mjs"];
add(
  "ts-build",
  "original",
  "build",
  [node, "node_modules/typescript/bin/tsc"],
  inputs,
);
const testArgs = [
  "--experimental-strip-types",
  "--test",
  "--test-reporter=spec",
];
function suite(stage) {
  const opts = stage === "original" ? [] : hook;
  const src = stage === "original" ? inputs : [...inputs, ...rustInputs];
  add(
    stage + "-suite",
    stage,
    "test",
    [
      node,
      ...opts,
      ...testArgs,
      ...tests.filter((p) => !p.includes("/adapters/")),
    ],
    src,
  );
  add(
    stage + "-nested",
    stage,
    "test",
    [
      node,
      ...opts,
      "--import",
      "./bridge/adapter-test.mjs",
      ...testArgs,
      ...tests.filter((p) => p.includes("/adapters/")),
    ],
    src,
  );
}
suite("original");
const manifest = "bridge/native/Cargo.toml";
const env = [
  "env",
  "RUSTC=" + rustc,
  "CARGO_HOME=" + (process.env.CARGO_HOME || join(homedir(), ".cargo")),
];
add(
  "native-build",
  "replacement",
  "build",
  [
    ...env,
    cargo,
    "build",
    "--release",
    "--locked",
    "--offline",
    "--manifest-path",
    manifest,
  ],
  rustInputs,
);
const extension = process.platform === "darwin" ? "dylib" : "so";
add(
  "native-install",
  "replacement",
  "build",
  [
    "cp",
    "bridge/native/target/release/librustbucket_json_server_filter." +
      extension,
    binary,
  ],
  rustInputs,
);
suite("replacement");
add(
  "differential",
  "replacement",
  "test",
  [node, "bridge/compare.mjs"],
  [...inputs, ...rustInputs],
);
save(file("assessment.json"), {
  schema: "rustbucket/assessment-config-v1",
  project: ".",
  entries: ["src/bin.ts"],
  sources,
  manifests: ["package.json"],
  locks: ["pnpm-lock.yaml"],
  checks,
  timeoutMs: 120000,
  maxBytes: 1048576,
});
const a = await assessProject(file("assessment.json"), path("assessment"));
const decisions = decisionTemplate(a);
decisions.boundary = "http";
decisions.verification = "migration.json";
decisions.rationale =
  "Only the pure matchesWhere predicate is replaced. Keep routing, parsing, CRUD, pagination and LowDB under the original owner.";
const reasons = {
  coverage:
    "Pinned production TS files and six untouched tests. The fixture exercises createApp with JSONFile, excluding CLI watch and JSON5.",
  builtin:
    "Keep Node filesystem, paths, URLs, crypto and CLI utilities in the upstream host. Use fixed IDs and a dedicated temporary database.",
  external:
    "Keep this dependency in the pnpm-locked application. Only the match predicate changes, and its type-fest import is type-only.",
  "host-api":
    "Retain environment, static path and lifecycle handling in Node. The test harness owns the loopback port and working directory.",
  "asset-url":
    "The CLI version option reads ../package.json. The manifest is hashed and remains in the original host.",
  unresolved:
    "The only unresolved resource is the CLI version manifest, included explicitly in the checked inventory.",
};
assert.equal(a.findings.length, 41);
for (const f of decisions.findings) {
  const finding = a.findings.find((x) => x.id === f.id);
  if (["asset-url", "unresolved"].includes(finding.kind))
    assert.ok(finding.file === "src/bin.ts" && finding.line === 77);
  assert.ok(Object.hasOwn(reasons, finding.kind));
  f.action = "acknowledge";
  f.reason = reasons[finding.kind];
}
save(path("decisions.json"), decisions);
const handoff = path("handoff");
await createHandoff(path("assessment"), path("decisions.json"), handoff);
async function verify(stage) {
  const check = await verifyProject(handoff, stage, path(stage));
  assert.equal(check.status, "passed", JSON.stringify(check.problems));
  const result = (id) =>
    Buffer.from(
      check.results.find((x) => x.id === id).execution.stdout,
      "base64",
    ).toString();
  const suite = result(stage + "-suite");
  for (const [text, total] of [
    [suite, 127],
    [result(stage + "-nested"), 2],
  ]) {
    assert.match(text, new RegExp("pass " + total + "\\b"));
    assert.match(text, /fail 0\b/);
    assert.match(text, /skipped 0\b/);
    assert.match(text, /cancelled 0\b/);
  }
  const calls = [...suite.matchAll(/G5 native calls (\d+)/g)].reduce(
    (n, m) => n + Number(m[1]),
    0,
  );
  if (stage === "replacement") assert.equal(calls, 60);
  else assert.equal(calls, 0);
  const comparison =
    stage === "replacement" ? JSON.parse(result("differential")) : null;
  return { stage, official: 127, nested: 2, calls, comparison };
}
const baseline = await verify("original");
const recorded = await runHttp("record", verification, path("baseline"));
assert.equal(recorded.status, "passed", JSON.stringify(recorded.problems));
run(cargo, ["fetch", "--locked", "--manifest-path", manifest]);
const candidate = await verify("replacement");
const checked = await runHttp(
  "check",
  verification,
  path("candidate"),
  path("baseline"),
);
assert.equal(checked.status, "passed", JSON.stringify(checked.problems));
const gate = path("checked");
const status = await migrationStatus(
  handoff,
  path("original"),
  path("replacement"),
  path("baseline"),
  path("candidate"),
  gate,
);
assert.equal(status.status, "checked", JSON.stringify(status.problems));
const result = await exercise(root, gate, file(binary));
await auditStatus(gate);
assert.deepEqual(snapshot(), before);
const summary = {
  schema: "rustbucket/json-server-qualification-v1",
  revision,
  archive: expected,
  node: process.version,
  pnpm,
  rust: run(rustc, ["--version"]),
  platform: [process.platform, process.arch],
  unchangedFiles: originals.length,
  tests: tests.map((p) => ({ path: p, sha256: before[p] })),
  findings: a.findings.length,
  baseline,
  candidate,
  addonSha256: hash(file(binary)),
  observationsPerTarget: checked.observations.length,
  gate: status.status,
  adoption: result,
};
save(path("summary.json"), summary);
console.log(JSON.stringify(summary));
