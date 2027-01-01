// Verify the outer ZIP before running this script. Node built-ins only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, sep, delimiter, relative } from "node:path";

const root = import.meta.dirname;
const name = "rustbucket-migration-0.14.0-offline.tgz";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (path) => JSON.parse(readFileSync(path));
function file(path) {
  const s = lstatSync(path);
  assert.ok(
    s.isFile() && s.nlink === 1 && s.size <= 32 * 1024 * 1024,
    "expected bounded regular file",
  );
  return readFileSync(path);
}
export function verify(dir, pin) {
  assert.match(
    pin,
    /^[0-9a-f]{64}$/,
    "supply the independent manifest SHA-256",
  );
  const manifest = file(join(dir, "manifest.json"));
  assert.equal(sha(manifest), pin, "manifest mismatch");
  const { schema, files, package: archive } = JSON.parse(manifest);
  assert.equal(schema, "rustbucket/pilot-v1");
  assert.equal(archive, name);
  const seen = [];
  function walk(path) {
    for (const item of readdirSync(path, { withFileTypes: true })) {
      const pathName = join(path, item.name);
      if (item.isDirectory()) {
        walk(pathName);
        continue;
      }
      const key = relative(dir, pathName);
      if (key === "manifest.json") continue;
      assert.ok(Object.hasOwn(files, key), "unexpected kit file: " + key);
      assert.equal(sha(file(pathName)), files[key], "changed kit file: " + key);
      seen.push(key);
    }
  }
  walk(dir);
  assert.deepEqual(seen.sort(), Object.keys(files).sort(), "incomplete kit");
  for (const key of ["pilot.mjs", "inventory.json", "LICENSE", name])
    assert.ok(seen.includes(key), "missing " + key);
  return {
    schema: "rustbucket/pilot-verification-v1",
    pin,
    archive,
    files: seen.length + 1,
  };
}

function save(path, value) {
  const data = JSON.stringify(value, null, 2) + "\n";
  writeFileSync(path, data, { flag: "wx", mode: 0o600 });
  return sha(data);
}

function install(destination, native, verification) {
  const dest = resolve(destination);
  const parent = realpathSync(resolve(dest, ".."));
  assert.ok(
    parent !== root && !parent.startsWith(root + sep),
    "install outside the kit",
  );
  assert.equal(process.version, "v26.13.1");
  assert.ok(
    ["darwin-arm64", "linux-x64"].includes(
      process.platform + "-" + process.arch,
    ),
    "unsupported platform",
  );
  mkdirSync(dest, { mode: 0o700 });
  const cwd = realpathSync(dest);
  const cargo = join(cwd, "cargo-home");
  const cache = join(cwd, "npm-cache");
  const bin = join(cwd, "tools/node_modules/.bin");
  const pkg = join(cwd, "tools/node_modules/@rustbucket/migration");
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(npm_config_|CARGO_|RUSTC|RB_|NODE_|RUSTFLAGS$)/i.test(key))
      delete env[key];
  }
  Object.assign(env, {
    PATH: bin + delimiter + env.PATH,
    CARGO_HOME: cargo,
    CARGO_NET_OFFLINE: "true",
    RUSTUP_AUTO_INSTALL: "0",
    RUSTUP_TOOLCHAIN: "1.100.0",
    npm_config_offline: "true",
    npm_config_cache: cache,
    npm_config_userconfig: join(cwd, "empty.npmrc"),
  });
  mkdirSync(cache);
  mkdirSync(cargo);
  writeFileSync(env.npm_config_userconfig, "", { flag: "wx" });
  writeFileSync(
    join(cargo, "config.toml"),
    [
      "[net]",
      "offline = true",
      "[source.crates-io]",
      'replace-with = "pilot"',
      "[source.pilot]",
      "directory = " + JSON.stringify(join(root, "vendor")),
      "",
    ].join("\n"),
    { flag: "wx" },
  );
  const call = (cmd, ...args) =>
    execFileSync(cmd, args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      timeout: 360000,
      maxBuffer: 4194304,
    });
  assert.equal(call("npm", "--version").trim(), "11.20.0");
  call(
    "npm",
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--prefix",
    join(cwd, "tools"),
    join(root, name),
  );
  const manifest = json(join(pkg, "package.json"));
  assert.ok(
    manifest.private === true &&
      manifest.version === "0.14.0" &&
      manifest.name === "@rustbucket/migration",
  );
  for (const [key, rel] of Object.entries(manifest.bin)) {
    assert.equal(realpathSync(join(bin, key)), join(pkg, rel));
  }
  const inventory = json(join(root, "inventory.json"));
  for (const dep of inventory.npm) {
    const dir = join(pkg, "node_modules", dep.name);
    assert.equal(json(join(dir, "package.json")).version, dep.version);
    assert.equal(sha(file(join(dir, "LICENSE"))), dep.licenseSha256);
  }
  const cli = (...args) => call(join(bin, "rustbucket"), ...args);
  const doctor = JSON.parse(cli("doctor", ...(native ? ["--native"] : [])));
  assert.ok(doctor.ok);
  const result = {
    ...verification,
    schema: "rustbucket/pilot-install-v1",
    platform: [process.platform, process.arch],
    version: manifest.version,
    commands: Object.keys(manifest.bin),
    doctor: doctor.ok,
    offline: true,
  };
  save(join(cwd, "installed.json"), result);
  if (!native) return result;
  const example = join(pkg, "examples/migration/strategy");
  const study = join(cwd, "study");
  call(process.execPath, join(example, "setup.mjs"), study);
  const original = sourceDigest(study);
  const out = join(study, "run");
  const resultPin = JSON.parse(
    cli("implement", "qualify", join(example, "adapter.mjs"), study, out),
  );
  const evidence = join(out, "evidence.json");
  assert.equal(sha(file(evidence)), resultPin.pin);
  assert.deepEqual(
    JSON.parse(
      cli("implement", "audit-qualification", evidence, resultPin.pin),
    ),
    resultPin.decisions,
  );
  assert.equal(sourceDigest(study), original, "rollback failed");
  const review = JSON.parse(cli("report", evidence, resultPin.pin, "--json"));
  assert.ok(
    review.restored &&
      !review.controlled &&
      review.jobs[0].selected === "original",
  );
  const data = json(evidence);
  const checks = checkTrial(out, data);
  writeFileSync(
    join(cwd, "review.md"),
    cli("report", evidence, resultPin.pin),
    { flag: "wx" },
  );
  const trial = {
    ...result,
    schema: "rustbucket/pilot-trial-v1",
    evidence: resultPin.pin,
    review: sha(file(join(cwd, "review.md"))),
    source: original,
    ...checks,
    restored: true,
    selected: "original",
  };
  const receipt = save(join(cwd, "trial.json"), trial);
  return { ...trial, receipt };
}

function sourceDigest(study) {
  const source = (dir) => join(study, dir, "normalize.ts");
  assert.notEqual(lstatSync(source("app")).ino, lstatSync(source("base")).ino);
  const original = file(source("base"));
  assert.deepEqual(
    file(source("app")),
    original,
    "source differs from baseline",
  );
  return sha(original);
}

// Read only. Do not execute installed tools, application scripts or native code on replay.
export function audit(dir, receipt, verification) {
  const raw = file(join(dir, "trial.json"));
  assert.equal(sha(raw), receipt, "trial receipt mismatch");
  const trial = JSON.parse(raw);
  assert.equal(trial.schema, "rustbucket/pilot-trial-v1");
  assert.equal(trial.pin, verification.pin);
  const study = join(dir, "study");
  assert.equal(sourceDigest(study), trial.source);
  assert.equal(sha(file(join(dir, "review.md"))), trial.review, "review drift");
  const out = join(study, "run");
  const evidence = file(join(out, "evidence.json"));
  assert.equal(sha(evidence), trial.evidence, "evidence drift");
  const checks = checkTrial(out, JSON.parse(evidence));
  for (const [key, value] of Object.entries(checks))
    assert.equal(value, trial[key]);
  return {
    schema: "rustbucket/pilot-audit-v1",
    receipt,
    ...checks,
    restored: true,
  };
}

export function checkTrial(out, data) {
  assert.equal(data.jobs.length, 1);
  const [job] = data.jobs;
  assert.equal(job.spec.id, "trim");
  assert.equal(job.rollback.runtime, "rollback");
  assert.equal(job.rollback.native, 0);
  assert.equal(job.rollback.loads, 0);
  assert.equal(job.train.length, 44);
  assert.equal(job.validate.length, 84);
  assert.equal(job.observation, null);
  for (const dir of ["app", "base"])
    assert.equal(
      sha(file(join(out, "..", dir, "test.mjs"))),
      data.tests.original.titles,
      "test drift",
    );
  assert.ok(
    data.restored &&
      data.tests.original.passed === 2 &&
      data.tests.original.failed === 0,
  );
  assert.deepEqual(data.tests.patched, data.tests.original);
  assert.deepEqual(data.tests.restored, data.tests.original);
  const rows = [
    ...job.train,
    ...job.validate,
    job.rollback,
    ...(job.observation ? [job.observation] : []),
  ];
  const outputs = new Set();
  const traces = new Set();
  for (const row of rows) {
    const { phase, mode, block } = row.slot;
    assert.ok(
      ["train", "validate"].includes(phase) &&
        /^[a-z]+$/.test(mode) &&
        Number.isSafeInteger(block),
    );
    const prefix = ["trim", phase, block, mode].join("-");
    const bytes = file(join(out, prefix + ".out"));
    assert.equal(
      bytes.toString(),
      phase === "train" ? "one" : "two 🌏",
      "persisted output mismatch",
    );
    assert.equal(sha(bytes), row.result.persisted);
    outputs.add(prefix);
    if (row.trace.length) {
      const name = prefix + ".jsonl";
      const trace = JSON.parse(file(join(out, name)));
      assert.deepEqual([trace], row.trace, "native trace drift");
      traces.add(name);
    }
  }
  assert.equal(outputs.size, rows.length);
  assert.equal(
    readdirSync(out).filter((x) => x.endsWith(".out")).length,
    rows.length,
  );
  assert.deepEqual(
    readdirSync(out)
      .filter((name) => name.startsWith("trim-") && name.endsWith(".jsonl"))
      .sort(),
    [...traces].sort(),
    "trace inventory drift",
  );
  const fixed = job.validate.filter(
    (r) => r.slot.mode === "fixed" && r.slot.block >= 0,
  );
  assert.ok(
    fixed.length === 20 &&
      fixed.every((r) => r.native === 1 && r.loads === 1 && r.js === 0),
    "missing native validation",
  );
  const model = data.results.clean;
  for (const row of fixed) {
    const [trace] = row.trace;
    assert.equal(trace.clean.native, 1);
    assert.equal(trace.clean.fallback, 0);
  }
  assert.ok(
    model.cases === 238 && model.negativeControls === 2 && model.disabled,
  );
  const binding = join(out, "bundle/clean/binding");
  function checked(name, expected) {
    const bytes = file(join(binding, name));
    assert.equal(sha(bytes), expected, "binding drift: " + name);
    return bytes;
  }
  checked("native.node", model.binary);
  const manifest = JSON.parse(checked("manifest.json", model.manifest));
  const build = JSON.parse(checked("build.json", model.build));
  assert.equal(manifest.schema, "rustbucket/binding-v1");
  assert.equal(build.identity, manifest.identity);
  assert.equal(build.sha256, model.binary);
  assert.ok(Object.hasOwn(manifest.files, "src/component.rs"));
  assert.ok(
    lstatSync(join(binding, "src")).isDirectory(),
    "linked source directory",
  );
  for (const [name, digest] of Object.entries(manifest.files)) {
    assert.match(name, /^(?:src\/)?[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/);
    checked(name, digest);
  }

  return {
    binary: model.binary,
    bindingFiles: Object.keys(manifest.files).length,
    traces: traces.size,
    outputs: outputs.size,
    nativeValidation: fixed.length,
    differential: model.cases,
  };
}

if (import.meta.main) {
  try {
    const [cmd, pin, dest, receipt, ...rest] = process.argv.slice(2);
    assert.ok(
      !rest.length &&
        ((cmd === "verify" && !dest) ||
          (["install", "trial"].includes(cmd) && dest && !receipt) ||
          (cmd === "audit" && dest && receipt)),
      "Usage: node pilot.mjs verify PIN | install PIN NEW_DIR | trial PIN NEW_DIR | audit PIN TRIAL RECEIPT_SHA256",
    );
    const result = verify(root, pin);
    console.log(
      JSON.stringify(
        cmd === "verify"
          ? result
          : cmd === "audit"
            ? audit(dest, receipt, result)
            : install(dest, cmd === "trial", result),
      ),
    );
  } catch (e) {
    console.error(String(e.message).slice(0, 600));
    process.exitCode = 1;
  }
}
