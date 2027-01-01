// Exercise a pinned upstream tree under work/. No upstream checkout or user data is edited.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  renameSync,
  statSync,
} from "node:fs";
import { resolve, join, relative, sep } from "node:path";

const revision = "89a3d70d40ef6deaae8b7e72c283917b2289374e";
const archive =
  "1173631994d9050995a7d61610c449569a034441fd11e0575218af66654d7415";
const mediaTools = {
  ffmpeg: "09fff5ab06c3530e3c6e0b205b4c07cf8c84d4f1b05b29889f7143e7c76f8bdc",
  ffprobe: "590608feb2ac445acf4eb20cfaa3bfa9e6bbd995bbbe648200729b5635c40f12",
};
assert.equal(process.platform, "darwin");
assert.equal(process.arch, "arm64");
assert.equal(process.versions.node, "26.13.1");
assert.equal(process.argv.length, 3, "Pass a fresh output path under work/");
const tools = import.meta.dirname;
const repo = resolve(tools, "../..");
const root = resolve(process.argv[2]);
assert.ok(
  root.startsWith(join(repo, "work") + sep),
  "Choose an output under work/",
);
mkdirSync(resolve(root, ".."), { recursive: true });
mkdirSync(root, { mode: 0o700 });
const app = join(root, "app"),
  source = join(root, "source");
const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const digest = (file) => hash(readFileSync(file));
const env = {
  ...process.env,
  YARN_ENABLE_TELEMETRY: "0",
  YARN_ENABLE_GLOBAL_CACHE: "0",
  YARN_CACHE_FOLDER: join(root, "cache"),
  YARN_NPM_REGISTRY_SERVER: "https://registry.npmjs.org",
};
for (const name of [
  "RUSTBUCKET_INTERVALS",
  "ELECTRON_RUN_AS_NODE",
  "ELECTRON_OVERRIDE_DIST_PATH",
  "electron_use_remote_checksums",
  "npm_config_electron_use_remote_checksums",
])
  delete env[name];
function run(label, cmd, args, cwd = root, extra = {}) {
  console.log(label);
  const log = join(root, label + ".log");
  try {
    const result = execFileSync(cmd, args, {
      cwd,
      env: { ...env, ...extra },
      encoding: "utf8",
      timeout: 420000,
      maxBuffer: 32 * 1024 * 1024,
      stdio: "pipe",
    });
    writeFileSync(log, result);
    return result.trim();
  } catch (err) {
    writeFileSync(log, (err.stdout ?? "") + "\n" + (err.stderr ?? ""));
    throw new Error(label + " failed. See " + log);
  }
}
function download(name, url, file, sha) {
  run(name, "curl", [
    "-fsSL",
    "--retry",
    "2",
    "--max-time",
    "180",
    url,
    "-o",
    file,
  ]);
  assert.equal(digest(file), sha, "Unexpected " + name + " archive");
}
const upstream = join(root, "upstream.tgz");
download(
  "source-download",
  "https://codeload.github.com/mifi/lossless-cut/tar.gz/" + revision,
  upstream,
  archive,
);
mkdirSync(source);
run("extract", "tar", ["-xzf", upstream, "--strip-components=1", "-C", source]);
const paths = readdirSync(source, { recursive: true })
  .filter((p) => statSync(join(source, p)).isFile())
  .sort();
assert.equal(paths.length, 400);
const inputs = Object.fromEntries(
  paths.map((p) => [p, digest(join(source, p))]),
);
const testPaths = paths.filter((p) => p.endsWith(".test.ts"));
assert.equal(testPaths.length, 19);
const fixtures = paths.filter(
  (p) => p.endsWith(".snap") || p.includes("/test/fixtures/"),
);
const overlay = [
  "src/main/ffmpeg.ts",
  "src/main/ffmpegUtil.ts",
  "src/main/index.ts",
];
function inspect(changed) {
  assert.deepEqual(
    paths.filter((p) => digest(join(source, p)) !== inputs[p]),
    [],
  );
  assert.deepEqual(
    paths.filter((p) => digest(join(app, p)) !== inputs[p]),
    changed ? overlay : [],
  );
}
cpSync(source, app, { recursive: true });
const meta = json(join(app, "package.json"));
assert.equal(meta.version, "3.70.3");
assert.equal(meta.packageManager, "yarn@4.18.0");
const yarn = (label, args, extra) =>
  run(
    label,
    process.execPath,
    [".yarn/releases/yarn-4.18.0.cjs", ...args],
    app,
    extra,
  );
const step = (label, script, ...args) =>
  run(
    label,
    process.execPath,
    [join(tools, script + ".mjs"), root, ...args],
    repo,
  );
yarn("install", ["install", "--immutable", "--mode=skip-build"]);
inspect(false);
const counts = {};
let baseline;
function tests(stage, enabled = false, modified = false) {
  inspect(modified);
  const log = yarn(
    stage,
    ["test", "run", "--reporter=json", "--outputFile=../" + stage + ".json"],
    { RUSTBUCKET_INTERVALS: enabled ? "rust" : "typescript" },
  );
  assert.equal(log.includes("RUSTBUCKET_NATIVE_INTERVAL"), enabled);
  const report = json(join(root, stage + ".json"));
  assert.equal(report.numPassedTests, 167);
  assert.equal(report.numTotalTests, 167);
  assert.equal(report.numFailedTests, 0);
  assert.equal(
    report.snapshot.updated +
      report.snapshot.added +
      report.snapshot.filesRemoved,
    0,
  );
  assert.deepEqual(
    report.testResults.map((t) => relative(app, t.name)).sort(),
    testPaths,
  );
  const names = report.testResults
    .flatMap((t) =>
      t.assertionResults.map((a) => {
        assert.equal(a.status, "passed");
        return relative(app, t.name) + "#" + a.fullName;
      }),
    )
    .sort();
  assert.equal(names.length, 167);
  baseline ??= names;
  assert.deepEqual(names, baseline);
  counts[stage] = {
    passed: names.length,
    native: enabled,
    namesSha256: hash(JSON.stringify(names)),
  };
  inspect(modified);
}
tests("original");
const media = join(app, "ffmpeg/darwin-arm64");
mkdirSync(media, { recursive: true });
for (const [tool, sha] of Object.entries(mediaTools)) {
  const file = join(media, tool);
  download(
    tool + "-download",
    "https://github.com/mifi/ffmpeg-build-script/releases/download/9.1-1/" +
      tool +
      "-macos-ARM64",
    file,
    sha,
  );
  chmodSync(file, 0o755);
  run(tool, file, ["-version", "-hide_banner"]);
}
const electron = join(app, "node_modules/electron");
assert.equal(json(join(electron, "package.json")).version, "45.0.0");
const runtimeSha = json(join(electron, "checksums.json"))[
  "electron-v45.0.0-darwin-arm64.zip"
];
assert.equal(
  runtimeSha,
  "896c3a50b148e89a158dca08a6996a022ddf39b23aac871e107f5b4087f8caa9",
);
run("electron", process.execPath, ["node_modules/electron/install.js"], app);
yarn("build-original", ["build"]);
inspect(false);
step("native", "build-binding");
run(
  "clippy",
  "cargo",
  ["clippy", "--locked", "--offline", "--", "-D", "warnings"],
  join(root, "node"),
);
step("sign", "sign");
const comparison = JSON.parse(step("compare", "compare"));
assert.equal(comparison.comparisons, 4100);
step("overlay", "overlay");
yarn("typecheck", ["tsc"]);
tests("candidate", true, true);
tests("disabled", false, true);
yarn("build-candidate", ["build"]);
step("package-full", "package");
step("package-absent", "package", "absent");
step("desktop", "desktop");
inspect(true);
// Keep the exact staged sources and perform a separate source-level rollback.
renameSync(join(app, "src/main"), join(root, "migrated-main"));
cpSync(join(source, "src/main"), join(app, "src/main"), { recursive: true });
tests("restored");
const desktop = json(join(root, "desktop.json"));
const summary = {
  schema: "rustbucket/losslesscut-qualification-v1",
  revision,
  archive,
  version: meta.version,
  license: meta.license,
  node: process.version,
  rust: run("rustc", "rustc", ["--version"]),
  platform: [process.platform, process.arch],
  yarn: meta.packageManager,
  lock: inputs["yarn.lock"],
  runtimeSha,
  mediaTools,
  files: paths.length,
  overlay,
  added: ["rbBinding.d.mts", "rbOriginal.ts", "rbProbe.ts"],
  preserved: Object.fromEntries(
    [...testPaths, ...fixtures].map((p) => [p, inputs[p]]),
  ),
  counts,
  comparison,
  desktop,
  sourceRollback: true,
};
writeFileSync(
  join(root, "summary.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
console.log("Passed", join(root, "summary.json"));
