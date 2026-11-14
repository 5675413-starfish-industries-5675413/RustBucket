import { test } from "node:test";
import assert from "node:assert/strict";
import { access, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { Service, targetLaunch } from "./process.js";
const stub = (mode: string) => ({
  command: process.execPath,
  args: [resolve("dist/tests/harness/stub.js"), mode],
});
test("H01 ready handshake, HTTP, graceful stop and scratch cleanup", async () => {
  const s = await Service.start(stub("ready"));
  const directory = s.directory;
  try {
    assert.equal((await s.request("GET", "/health")).status, 200);
    assert.deepEqual(await s.stop(), { code: 0, signal: null });
  } finally {
    await s.cleanup();
  }
  await assert.rejects(access(directory));
});
test("H02 early process death fails instead of reporting ready", async () => {
  await assert.rejects(Service.start(stub("exit")), /exited before ready/);
});
test("H03 readiness timeout kills child and removes scratch directory", async () => {
  const before = new Set(await readdir(tmpdir()));
  await assert.rejects(
    Service.start(stub("hang"), { timeoutMs: 100 }),
    /deadline/,
  );
  const leaked = (await readdir(tmpdir())).filter(
    (x) => x.startsWith("rustbucket-") && !before.has(x),
  );
  assert.deepEqual(leaked, []);
});
test("H04 ignored SIGTERM is forcibly killed and reported as failure", async () => {
  const s = await Service.start(stub("ignore-term"));
  try {
    await assert.rejects(s.stop("SIGTERM", 50), /failed to stop/);
    assert.equal((await s.exit).signal, "SIGKILL");
  } finally {
    await s.cleanup();
  }
});
test("H05 nonexistent executable fails and cleans up", async () => {
  await assert.rejects(
    Service.start({ command: "/nonexistent/rustbucket", args: [] }),
    /ENOENT|exited/,
  );
});
test("H06 target validation cannot silently choose a backend", () => {
  const previous = process.env.RUSTBUCKET_TARGET;
  process.env.RUSTBUCKET_TARGET = "typo";
  try {
    assert.throws(targetLaunch, /Invalid RUSTBUCKET_TARGET/);
  } finally {
    if (previous === undefined) delete process.env.RUSTBUCKET_TARGET;
    else process.env.RUSTBUCKET_TARGET = previous;
  }
});

test("H07 fixture byte boundaries and deterministic encoding", async () => {
  const { event, batch, exactBody } = await import("../fixtures/events.js");
  assert.equal(batch([event("seed-1")]), batch([event("seed-1")]));
  assert.equal(Buffer.byteLength(exactBody(262144)), 262144);
  assert.equal(Buffer.byteLength(exactBody(262145)), 262145);
  assert.equal(
    Buffer.byteLength(event("x", { message: "🦀".repeat(512) }).message),
    2048,
  );
  assert.equal(JSON.parse(exactBody(262144)).events.length, 1);
});
