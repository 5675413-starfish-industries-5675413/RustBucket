import { test, type TestContext } from "node:test";
import { execFileSync } from "node:child_process";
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

const launch = () =>
  Service.start({
    command: process.execPath,
    args: [resolve("dist/tests/harness/exit-stub.js")],
  });

// Block the parent's JS loop until the OS reports its owned child as a zombie.
// This is a state handshake, not a sleep intended to guess when exit occurred.
function zombie(s: Service, code: number, t: TestContext) {
  assert.equal(s.child.exitCode, null);
  assert.equal(s.child.stdin!.write(`${code}\n`), true);
  const deadline = performance.now() + 5000;
  let status = "";
  while (performance.now() < deadline) {
    status = execFileSync("ps", ["-p", String(s.child.pid), "-o", "stat="], {
      encoding: "utf8",
      timeout: 1000,
    }).trim();
    if (status.startsWith("Z")) break;
  }
  assert.match(status, /^Z/, "Child must be observed dead but unreaped");
  assert.equal(
    s.child.exitCode,
    null,
    "Node exit callback must still be pending",
  );
  let probe = "success";
  try {
    process.kill(-s.child.pid!, 0);
  } catch (error) {
    probe = (error as NodeJS.ErrnoException).code ?? "unknown";
  }
  assert.equal(probe, process.platform === "darwin" ? "EPERM" : "success");
  t.diagnostic(`Observed zombie; group signal probe: ${probe}`);
}

for (const code of [0, 7]) {
  test(`H08.${code} unreaped child preserves actual exit status`, async (t) => {
    const s = await launch();
    try {
      zombie(s, code, t);
      assert.deepEqual(await s.stop(), { code, signal: null });
    } finally {
      await s.cleanup();
    }
    await assert.rejects(access(s.directory));
  });
}

test("H09 cleanup waits for an unreaped child before deleting its directory", async (t) => {
  const s = await launch();
  try {
    zombie(s, 0, t);
    await s.cleanup();
    assert.deepEqual(await s.exit, { code: 0, signal: null });
    await assert.rejects(access(s.directory));
  } finally {
    await s.cleanup();
  }
});

test("H10 denied signals against a live child fail and preserve its directory", async (t) => {
  const s = await launch();
  const denied = Object.assign(
    new Error("synthetic live-child permission denial"),
    { code: "EPERM" },
  );
  const original = process.kill;
  const mock = t.mock.method(
    process,
    "kill",
    (pid: number, signal?: NodeJS.Signals | number) => {
      if (pid === -s.child.pid!) throw denied;
      return original(pid, signal);
    },
  );
  try {
    await assert.rejects(s.stop("SIGTERM", 50), (e) => e === denied);
    assert.equal(s.child.exitCode, null);
    assert.equal((await s.request("GET", "/health")).status, 200);
    await assert.rejects(s.cleanup(), (e) => e === denied);
    await access(s.directory);
  } finally {
    mock.mock.restore();
    await s.cleanup();
  }
});

test("H11 unrelated signal errors remain errors", async (t) => {
  const s = await launch();
  const invalid = Object.assign(new Error("synthetic invalid signal"), {
    code: "EINVAL",
  });
  const original = process.kill;
  const mock = t.mock.method(
    process,
    "kill",
    (pid: number, signal?: NodeJS.Signals | number) => {
      if (pid === -s.child.pid!) throw invalid;
      return original(pid, signal);
    },
  );
  try {
    await assert.rejects(s.stop(), (e) => e === invalid);
    assert.equal((await s.request("GET", "/health")).status, 200);
  } finally {
    mock.mock.restore();
    await s.cleanup();
  }
});
