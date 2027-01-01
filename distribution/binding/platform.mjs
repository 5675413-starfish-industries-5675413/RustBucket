import assert from "node:assert/strict";
import { release } from "node:os";

// v1 qualifies a narrow runtime matrix. No implicit musl/gnu substitution.
export function currentTarget() {
  const { platform: os, arch, versions } = process;
  const libc =
    os === "linux"
      ? process.report.getReport().header.glibcVersionRuntime
      : null;
  return {
    os,
    arch,
    node: versions.node,
    napi: versions.napi,
    runtime:
      os === "darwin"
        ? "darwin-" + release().split(".")[0]
        : libc
          ? "glibc-" + libc
          : "unknown",
  };
}

export function supported(target) {
  assert.equal(target.node, "26.13.1", "Use pinned Node 26.13.1");
  assert.ok(Number(target.napi) >= 8, "Node-API 8 required");
  assert.ok(
    (target.os === "darwin" &&
      target.arch === "arm64" &&
      /^darwin-\d+$/.test(target.runtime)) ||
      (target.os === "linux" &&
        target.arch === "x64" &&
        /^glibc-\d+\.\d+$/.test(target.runtime)),
    "Unsupported native package target",
  );
}

export function verifyBuild(build, identity) {
  assert.equal(build.identity, identity, "Binding identity mismatch");
  assert.match(build.compiler, /^rustc 1\.100\.0 /);
  assert.equal(build.os, process.platform);
  assert.equal(build.arch, process.arch);
  assert.deepEqual(build.target, currentTarget(), "Native target mismatch");
}
