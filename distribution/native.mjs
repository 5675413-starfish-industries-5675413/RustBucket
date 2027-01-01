import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { supported, verifyBuild } from "./binding/platform.mjs";

const digest = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const write = (file, obj) =>
  writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", { flag: "wx" });

function pack(root, stage, metadata, files) {
  const header = join(stage, "package.json");
  write(header, metadata);
  const [info] = JSON.parse(
    execFileSync(
      "npm",
      [
        "pack",
        "--offline",
        "--ignore-scripts",
        "--json",
        "--pack-destination",
        root,
      ],
      { cwd: stage, timeout: 60000, encoding: "utf8" },
    ),
  );
  assert.equal(info.name, metadata.name);
  assert.equal(info.version, metadata.version);
  assert.deepEqual(
    info.files.map((f) => f.path).sort(),
    ["package.json", ...files].sort(),
  );
  const bytes = readFileSync(join(root, info.filename));
  assert.equal(
    "sha512-" + createHash("sha512").update(bytes).digest("base64"),
    info.integrity,
  );
  return {
    name: info.name,
    version: info.version,
    filename: info.filename,
    integrity: info.integrity,
    manifestSha256: digest(header),
  };
}

// Called only after regenerating and checking the source tree against the supplied inputs.
export function packNative(checked, dir, out) {
  const build = JSON.parse(readFileSync(join(dir, "build.json"), "utf8"));
  const { identity } = checked;
  verifyBuild(build, identity);
  supported(build.target);
  const binary = join(dir, "native.node");
  assert.ok(lstatSync(binary).isFile(), "Expected regular addon");
  assert.equal(digest(binary), build.sha256, "Native artifact drift");
  // Explicit packaging loads the trusted addon in a fresh process. Never call the component.
  execFileSync(
    process.execPath,
    [
      "-e",
      `
    const addon = require(process.argv[1]);
    if (addon.identity !== process.argv[2] || typeof addon.invoke !== "function")
      throw Error("Wrong native binding");
  `,
      binary,
      identity,
    ],
    { timeout: 15000, stdio: ["ignore", "pipe", "pipe"] },
  );

  mkdirSync(dirname(out), { recursive: true });
  mkdirSync(out, { mode: 0o700 });
  const js = join(out, "wrapper"),
    native = join(out, "native");
  mkdirSync(js);
  mkdirSync(native);
  const name =
    "@rustbucket-local/" +
    checked.name.toLowerCase().slice(0, 32) +
    "-" +
    identity.slice(0, 16);
  const base = {
    version: "0.0.0-b" + build.sha256,
    private: true,
    license: "UNLICENSED",
    engines: { node: build.target.node },
  };
  copyFileSync(binary, join(native, "native.node"));
  assert.equal(digest(join(native, "native.node")), build.sha256);
  const companion = pack(
    out,
    native,
    {
      ...base,
      name: name + "-" + build.os + "-" + build.arch,
      os: [build.os],
      cpu: [build.arch],
      ...(build.os === "linux" ? { libc: ["glibc"] } : {}),
    },
    ["native.node"],
  );
  const files = {};
  const generated = JSON.parse(
    readFileSync(join(dir, "manifest.json"), "utf8"),
  );
  for (const f of [
    "index.mjs",
    "index.d.mts",
    "schema.json",
    "integrity.mjs",
    "platform.mjs",
  ]) {
    copyFileSync(join(dir, f), join(js, f));
    files[f] = digest(join(js, f));
    assert.equal(files[f], generated.files[f]);
  }
  const manifest = {
    schema: "rustbucket/prebuilt-v1",
    identity,
    build,
    companion,
    files,
  };
  write(join(js, "manifest.json"), manifest);
  const wrapper = pack(
    out,
    js,
    {
      ...base,
      name,
      type: "module",
      exports: { ".": { types: "./index.d.mts", import: "./index.mjs" } },
    },
    ["manifest.json", ...Object.keys(files)],
  );
  const report = {
    schema: "rustbucket/native-package-v1",
    identity,
    build,
    wrapper,
    companion,
  };
  write(join(out, "release.json"), report);
  return verifyRelease(out, digest(join(out, "release.json")));
}

// The caller pins the release receipt via a separate trusted channel.
// No archive extraction, npm invocation or native load during verification.
export function verifyRelease(dir, expected) {
  const header = join(dir, "release.json");
  assert.match(expected, /^[a-f0-9]{64}$/);
  assert.ok(lstatSync(header).isFile());
  const bytes = readFileSync(header);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    expected,
    "Release receipt drift",
  );
  const report = JSON.parse(bytes.toString("utf8"));
  assert.equal(report.schema, "rustbucket/native-package-v1");
  const { build, identity, wrapper, companion } = report;
  assert.match(identity, /^[a-f0-9]{64}$/);
  assert.match(build.sha256, /^[a-f0-9]{64}$/);
  verifyBuild(build, identity);
  supported(build.target);
  assert.match(
    wrapper.name,
    /^@rustbucket-local\/[a-z][a-z0-9_]{0,31}-[a-f0-9]{16}$/,
  );
  assert.ok(wrapper.name.endsWith("-" + identity.slice(0, 16)));
  assert.equal(
    companion.name,
    wrapper.name + "-" + build.os + "-" + build.arch,
  );
  for (const item of [wrapper, companion]) {
    assert.equal(item.version, "0.0.0-b" + build.sha256);
    assert.equal(
      item.filename,
      item.name.slice(1).replace("/", "-") + "-" + item.version + ".tgz",
    );
    const file = join(dir, item.filename);
    assert.ok(lstatSync(file).isFile());
    const integrity =
      "sha512-" +
      createHash("sha512").update(readFileSync(file)).digest("base64");
    assert.equal(integrity, item.integrity, "Package archive drift");
  }
  return { ...report, releaseSha256: expected };
}
