import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

const { currentTarget, supported, verifyBuild } = await import(
  new URL("../../../distribution/binding/platform.mjs", import.meta.url).href
);
const { verifyRelease } = await import(
  new URL("../../../distribution/native.mjs", import.meta.url).href
);
const target = currentTarget();
const identity = "a".repeat(64);
const build = {
  identity,
  compiler: "rustc 1.100.0 (fixture)",
  os: process.platform,
  arch: process.arch,
  target,
  sha256: "b".repeat(64),
};
test("native target policy accepts the two specified runtime shapes", () => {
  supported({ ...target, os: "darwin", arch: "arm64", runtime: "darwin-25" });
  supported({ ...target, os: "linux", arch: "x64", runtime: "glibc-2.39" });
});
for (const [name, patch] of Object.entries({
  musl: { runtime: "musl-1.2" },
  unknown: { runtime: "unknown" },
  architecture: { arch: "arm64" },
  windows: { os: "win32" },
  node: { node: "26.13.0" },
  napi: { napi: "7" },
})) {
  test("native target policy rejects " + name, () => {
    assert.throws(() =>
      supported({
        ...target,
        os: "linux",
        arch: "x64",
        runtime: "glibc-2.39",
        ...patch,
      }),
    );
  });
}
test("receipts bind the local runtime, compiler and generated identity", () => {
  verifyBuild(build, identity);
  for (const field of Object.keys(target)) {
    assert.throws(
      () =>
        verifyBuild(
          { ...build, target: { ...target, [field]: "different" } },
          identity,
        ),
      /target mismatch/,
    );
  }
  assert.throws(() =>
    verifyBuild({ ...build, compiler: "unrecognised" }, identity),
  );
  assert.throws(() => verifyBuild(build, "different"), /identity mismatch/);
});
test("release verification checks the external pin before parsing the receipt", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "rustbucket-release-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "release.json"), "invalid");
  assert.throws(() => verifyRelease(cwd, identity), /receipt drift/);
});
test("release verification rejects unexpected paths before reading an archive", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "rustbucket-path-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const name = "@rustbucket-local/example-" + identity.slice(0, 16);
  const wrapper = {
    name,
    version: "0.0.0-b" + build.sha256,
    filename: "../other.tgz",
  };
  const companion = {
    ...wrapper,
    name: name + "-" + build.os + "-" + build.arch,
  };
  const bytes = JSON.stringify({
    schema: "rustbucket/native-package-v1",
    build,
    identity,
    wrapper,
    companion,
  });
  await writeFile(join(cwd, "release.json"), bytes);
  assert.throws(
    () => verifyRelease(cwd, createHash("sha256").update(bytes).digest("hex")),
    /other.tgz/,
  );
});
