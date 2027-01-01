import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  existsSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const sha = (data) => createHash("sha256").update(data).digest("hex");
function replace(file, value, check) {
  const previous = readFileSync(file);
  try {
    writeFileSync(file, value);
    check();
  } finally {
    writeFileSync(file, previous);
  }
}

export function verifyNative(root, cli) {
  const pack = () =>
    cli("pack", "contract.ts", "component.rs", "generated", "release");
  const release = pack();
  const dir = join(root, "release");
  const verify = () => cli("verify", "release", release.releaseSha256);
  assert.deepEqual(verify(), release);
  const { wrapper, companion } = release;
  const js = join(dir, wrapper.filename),
    addon = join(dir, companion.filename);
  const receipt = join(dir, "release.json");
  assert.equal(sha(readFileSync(receipt)), release.releaseSha256);
  const rejected = [];
  for (const [name, file] of [
    ["receipt", receipt],
    ["wrapper", js],
    ["companion", addon],
  ]) {
    replace(file, "changed", () => assert.throws(verify, /drift/));
    rejected.push(name);
  }
  assert.deepEqual(verify(), release);
  assert.throws(pack, /EEXIST/);
  const build = join(root, "generated/build.json");
  const alternate = readFileSync(join(root, "roundtrip/native.node"));
  const invalidDir = join(root, "bad-release");
  const badPack = () =>
    cli("pack", "contract.ts", "component.rs", "generated", "bad-release");
  replace(
    build,
    JSON.stringify({
      ...release.build,
      target: { ...release.build.target, arch: "other" },
    }),
    () => assert.throws(badPack, /target mismatch/),
  );
  replace(join(root, "generated/native.node"), alternate, () => {
    assert.throws(badPack, /artifact drift/);
    replace(
      build,
      JSON.stringify({ ...release.build, sha256: sha(alternate) }),
      () => assert.throws(badPack, /Wrong native binding/),
    );
  });
  assert.ok(!existsSync(invalidDir));
  const cwd = mkdtempSync(join(tmpdir(), "rustbucket-native-"));
  try {
    const env = {
      PATH: dirname(process.execPath),
      HOME: cwd,
      npm_config_cache: join(cwd, "cache"),
      npm_config_offline: "true",
    };
    const options = { cwd, env, encoding: "utf8", timeout: 60000 };
    for (const cmd of ["cargo", "rustc"])
      assert.equal(
        spawnSync(cmd, ["--version"], options).error?.code,
        "ENOENT",
      );
    const run = (name, ...args) => execFileSync(name, args, options);
    const install = [
      "install",
      "--ignore-scripts",
      "--offline",
      "--no-audit",
      "--no-fund",
    ];
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({ private: true, type: "module" }),
    );
    const opposite = process.arch === "x64" ? "arm64" : "x64";
    // npm's --cpu override does not reliably emulate an incompatible host.
    // Make a separate negative fixture and let npm compare it with the real CPU.
    const wrong = join(cwd, "incompatible");
    mkdirSync(wrong);
    const meta = json(join(dir, "native/package.json"));
    assert.deepEqual(meta.cpu, [process.arch]);
    assert.deepEqual(meta.os, [process.platform]);
    writeFileSync(
      join(wrong, "package.json"),
      JSON.stringify({ ...meta, cpu: [opposite] }),
    );
    copyFileSync(join(dir, "native/native.node"), join(wrong, "native.node"));
    const [fixture] = JSON.parse(
      run("npm", "pack", "--offline", "--ignore-scripts", "--json", wrong),
    );
    const fail = spawnSync(
      "npm",
      [...install, join(cwd, fixture.filename)],
      options,
    );
    assert.notEqual(fail.status, 0);
    assert.match(fail.stderr, /EBADPLATFORM/);
    assert.ok(!existsSync(join(cwd, "node_modules", companion.name)));
    run("npm", ...install, js);
    for (const file of ["contract.ts", "original.ts", "tsconfig.json"])
      copyFileSync(join(root, file), join(cwd, file));
    writeFileSync(
      join(cwd, "consumer.mts"),
      read(join(root, "consumer.mts")).replace(
        "./generated/index.mjs",
        wrapper.name,
      ),
    );
    run(
      resolve(import.meta.dirname, "../node_modules/.bin/tsc"),
      "-p",
      "tsconfig.json",
    );
    copyFileSync(
      join(import.meta.dirname, "native-consumer.mjs"),
      join(cwd, "probe.mjs"),
    );
    const fallback = [];
    function probe(mode) {
      const result = JSON.parse(run(process.execPath, "probe.mjs", mode));
      if (mode === "enabled") {
        assert.deepEqual(result.owners, ["typescript", "rust", "typescript"]);
        assert.equal(result.loads, 1);
      } else {
        assert.equal(result.reason, "artifact-unavailable");
        assert.equal(result.loads, 0);
        fallback.push(mode);
      }
      return result;
    }
    probe("wrapper-only");
    run("npm", ...install, js, addon);
    const modules = join(cwd, "node_modules");
    const lock = json(join(cwd, "package-lock.json")).packages;
    for (const p of [wrapper, companion]) {
      assert.equal(lock["node_modules/" + p.name].integrity, p.integrity);
      const metadata = json(join(modules, p.name, "package.json"));
      assert.ok(!metadata.scripts && !metadata.dependencies);
    }
    const installed = join(modules, companion.name, "native.node");
    const metadata = join(modules, companion.name, "package.json");
    const manifest = join(modules, wrapper.name, "manifest.json");
    const result = probe("enabled");
    for (const field of ["os", "arch", "node", "napi", "runtime"]) {
      const changed = json(manifest);
      changed.build.target[field] = "other";
      replace(manifest, JSON.stringify(changed), () => probe("wrong-" + field));
    }
    replace(
      metadata,
      JSON.stringify({ ...json(metadata), version: "0.0.1" }),
      () => probe("wrong-version"),
    );
    replace(installed, alternate, () => probe("wrong-binary"));
    renameSync(installed, installed + ".hold");
    try {
      probe("missing-binary");
    } finally {
      renameSync(installed + ".hold", installed);
    }
    assert.deepEqual(probe("enabled"), result);
    run("npm", "ci", ...install.slice(1));
    assert.deepEqual(probe("enabled"), result);
    return {
      schema: "rustbucket/native-install-v1",
      release,
      offline: true,
      toolchainAbsent: true,
      rejectedArchiveChanges: rejected,
      packRejections: [
        "existing-destination",
        "target",
        "digest",
        "embedded-identity",
      ],
      npmRejectedCPU: opposite,
      fallback,
      installed: result,
      cleanReinstall: true,
    };
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}
