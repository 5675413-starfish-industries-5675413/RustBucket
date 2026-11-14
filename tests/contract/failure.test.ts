import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Service, targetLaunch } from "../harness/process.js";
import { inspect } from "../harness/inspect.js";
import { event, batch, exactBody } from "../fixtures/events.js";
function faultLaunch(name: string) {
  const launch = targetLaunch();
  const binary = process.env.RUSTBUCKET_TEST_BINARY;
  if (!binary)
    throw new Error(
      "RUSTBUCKET_TEST_BINARY required: fault tests cannot run against production or skip",
    );
  return {
    ...launch,
    ...(launch.args.length ? { args: [binary] } : { command: binary }),
    env: { RUSTBUCKET_FAULT: name },
  };
}
for (const [barrier, count] of [
  ["after_admission", 0],
  ["during_transaction", 0],
  ["after_commit", 3],
] as const)
  test(`F01 ${barrier} SIGKILL has atomic persisted outcome`, async () => {
    const s = await Service.start(faultLaunch(barrier));
    try {
      const request = s
        .request(
          "POST",
          "/v1/logs",
          batch([event("kill-a"), event("kill-b"), event("kill-c")]),
        )
        .catch(() => null);
      await s.waitEvent("barrier", barrier);
      assert.equal((await s.stop("SIGKILL")).signal, "SIGKILL");
      assert.equal(await request, null);
      const db = await inspect(s.db);
      assert.equal(db.integrity, "ok");
      assert.equal(db.rows.length, count);
      if (count)
        assert.deepEqual(
          db.rows.map((r) => r.id),
          ["kill-c", "kill-b", "kill-a"],
        );
      const restarted = await Service.start(undefined, { db: s.db });
      try {
        const r = await restarted.request("GET", "/v1/logs");
        assert.equal((r.body as { events: unknown[] }).events.length, count);
        await restarted.stop();
      } finally {
        await restarted.cleanup();
      }
    } finally {
      await s.cleanup();
    }
  });
test("F02 unavailable database path fails startup without fallback", async () => {
  const launch = targetLaunch();
  await access(launch.args[0] ?? launch.command);
  const scratch = await mkdtemp(join(tmpdir(), "rustbucket-open-"));
  try {
    const db = join(scratch, "directory");
    await mkdir(db);
    await assert.rejects(Service.start(undefined, { db }), /exited|deadline/);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
for (const name of ["writer_failure", "reader_failure"])
  test(`F03 ${name} settles pending work and exits nonzero`, async () => {
    const s = await Service.start(faultLaunch(name));
    try {
      const request = s
        .request("POST", "/v1/logs", batch([event("worker-failure")]))
        .catch(() => null);
      const barrier = await s.waitEvent("barrier", name);
      s.release(barrier);
      const outcome = await Promise.race([
        s.exit,
        new Promise<never>((_, reject) => {
          const timer = setTimeout(
            () => reject(new Error("Worker failure did not terminate process")),
            7000,
          );
          timer.unref();
        }),
      ]);
      assert.notEqual(outcome.code, 0);
      const reply = await request;
      if (reply) assert.equal(reply.status, 503);
      assert.equal((await inspect(s.db)).integrity, "ok");
    } finally {
      await s.cleanup();
    }
  });
test("F04 write count saturation rejects before mutation", async () => {
  const s = await Service.start(faultLaunch("after_admission"));
  const pending: Promise<unknown>[] = [];
  try {
    for (let i = 0; i < 64; i++) {
      pending.push(
        s
          .request("POST", "/v1/logs", batch([event(`queued-${i}`)]))
          .catch(() => null),
      );
      await s.waitEvent("barrier", "after_admission");
    }
    const rejected = await s.request(
      "POST",
      "/v1/logs",
      batch([event("must-not-commit")]),
    );
    assert.equal(rejected.status, 429);
    await s.stop("SIGKILL");
    await Promise.all(pending);
    const db = await inspect(s.db);
    assert.equal(db.integrity, "ok");
    assert.equal(
      db.rows.some((r) => r.id === "must-not-commit"),
      false,
    );
  } finally {
    await s.cleanup();
    await Promise.all(pending);
  }
});

test("F05 byte budget includes running work and releases after completion", async () => {
  const s = await Service.start(faultLaunch("after_admission"));
  const pending: Promise<Awaited<ReturnType<Service["request"]>> | null>[] = [];
  const barriers: Record<string, unknown>[] = [];
  try {
    // 32 * 262144 == 8 MiB, below the count limit of 64.
    for (let i = 0; i < 32; i++) {
      pending.push(
        s
          .request("POST", "/v1/logs", exactBody(262144, `bytes-${i}`))
          .catch(() => null),
      );
      barriers.push(await s.waitEvent("barrier", "after_admission"));
    }
    const rejected = await s.request(
      "POST",
      "/v1/logs",
      batch([event("byte-rejected")]),
    );
    assert.equal(rejected.status, 429);
    for (const barrier of barriers) s.release(barrier);
    assert.ok((await Promise.all(pending)).every((r) => r?.status === 201));
    const final = s.request(
      "POST",
      "/v1/logs",
      batch([event("after-release")]),
    );
    s.release(await s.waitEvent("barrier", "after_admission"));
    assert.equal((await final).status, 201);
    await s.stop();
    const db = await inspect(s.db);
    assert.equal(db.rows.length, 33);
    assert.equal(
      db.rows.some((r) => r.id === "byte-rejected"),
      false,
    );
  } finally {
    await s.cleanup();
    await Promise.all(pending);
  }
});
test("F06 read admission is bounded and tokens return", async () => {
  const s = await Service.start(faultLaunch("after_read_admission"));
  const pending: Promise<Awaited<ReturnType<Service["request"]>> | null>[] = [];
  const barriers: Record<string, unknown>[] = [];
  try {
    for (let i = 0; i < 32; i++) {
      pending.push(s.request("GET", "/v1/logs").catch(() => null));
      barriers.push(await s.waitEvent("barrier", "after_read_admission"));
    }
    assert.equal((await s.request("GET", "/v1/logs")).status, 429);
    for (const b of barriers) s.release(b);
    assert.ok((await Promise.all(pending)).every((r) => r?.status === 200));
    const final = s.request("GET", "/v1/logs");
    s.release(await s.waitEvent("barrier", "after_read_admission"));
    assert.equal((await final).status, 200);
  } finally {
    await s.cleanup();
    await Promise.all(pending);
  }
});
test("F07 global guard precedes malformed JSON at saturation", async () => {
  const s = await Service.start(faultLaunch("before_parse"));
  const pending: Promise<unknown>[] = [];
  const barriers: Record<string, unknown>[] = [];
  try {
    // The barrier affects /v1/logs only, so readiness probes can complete.
    for (let i = 0; i < 256; i++) {
      pending.push(s.request("POST", "/v1/logs", "{").catch(() => null));
      barriers.push(await s.waitEvent("barrier", "before_parse"));
    }
    const reply = await s.request("POST", "/v1/logs", "{");
    assert.equal(reply.status, 429);
    assert.deepEqual(reply.body, {
      error: {
        code: "overloaded",
        message: "Service admission limit reached.",
      },
    });
    for (const b of barriers) s.release(b);
    await Promise.all(pending);
    const final = s.request("POST", "/v1/logs", "{");
    s.release(await s.waitEvent("barrier", "before_parse"));
    assert.equal((await final).status, 400);
  } finally {
    await s.cleanup();
    await Promise.all(pending);
  }
});
test("F08 pre-admission kill produces no mutation", async () => {
  const s = await Service.start(faultLaunch("before_admission"));
  const request = s
    .request("POST", "/v1/logs", batch([event("not-admitted")]))
    .catch(() => null);
  try {
    await s.waitEvent("barrier", "before_admission");
    await s.stop("SIGKILL");
    assert.equal(await request, null);
    assert.deepEqual((await inspect(s.db)).rows, []);
  } finally {
    await s.cleanup();
    await request;
  }
});
test("F09 graceful drain commits admitted operations before exit", async () => {
  const s = await Service.start(faultLaunch("after_admission"));
  const pending: Promise<Awaited<ReturnType<Service["request"]>> | null>[] = [];
  const barriers: Record<string, unknown>[] = [];
  try {
    for (let i = 0; i < 3; i++) {
      pending.push(
        s
          .request("POST", "/v1/logs", batch([event(`drain-${i}`)]))
          .catch(() => null),
      );
      barriers.push(await s.waitEvent("barrier", "after_admission"));
    }
    s.signal("SIGTERM");
    await s.waitEvent("draining");
    const racing = await s
      .request("POST", "/v1/logs", batch([event("drain-rejected")]))
      .catch(() => null);
    if (racing) {
      assert.equal(racing.status, 503);
      assert.deepEqual(racing.body, {
        error: { code: "service_unavailable", message: "Service unavailable." },
      });
    }
    for (const b of barriers) s.release(b);
    assert.ok((await Promise.all(pending)).every((r) => r?.status === 201));
    assert.equal((await s.stop()).code, 0);
    const db = await inspect(s.db);
    assert.deepEqual(
      db.rows.map((r) => r.id),
      ["drain-2", "drain-1", "drain-0"],
    );
  } finally {
    await s.cleanup();
    await Promise.all(pending);
  }
});
test("F10 client disconnect retains admitted byte permit until storage settles", async () => {
  const s = await Service.start(faultLaunch("after_admission"));
  const pending: Promise<unknown>[] = [];
  const barriers: Record<string, unknown>[] = [];
  const abort = new AbortController();
  try {
    const disconnected = fetch(`http://127.0.0.1:${s.port}/v1/logs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: exactBody(262144, "disconnected"),
      signal: abort.signal,
    }).catch(() => null);
    pending.push(disconnected);
    barriers.push(await s.waitEvent("barrier", "after_admission"));
    abort.abort();
    await disconnected;
    for (let i = 1; i < 32; i++) {
      pending.push(
        s
          .request("POST", "/v1/logs", exactBody(262144, `held-${i}`))
          .catch(() => null),
      );
      barriers.push(await s.waitEvent("barrier", "after_admission"));
    }
    assert.equal(
      (
        await s.request(
          "POST",
          "/v1/logs",
          batch([event("disconnect-rejected")]),
        )
      ).status,
      429,
    );
    for (const b of barriers) s.release(b);
    await Promise.all(pending);
    await s.stop();
    const db = await inspect(s.db);
    assert.equal(db.rows.length, 32);
    assert.equal(
      db.rows.some((r) => r.id === "disconnected"),
      true,
    );
  } finally {
    abort.abort();
    await s.cleanup();
    await Promise.all(pending);
  }
});

test("F11 worker failure during drain is fatal, not graceful success", async () => {
  const s = await Service.start(faultLaunch("writer_failure"));
  const pending = s
    .request("POST", "/v1/logs", batch([event("drain-worker")]))
    .catch(() => null);
  try {
    const barrier = await s.waitEvent("barrier", "writer_failure");
    s.signal("SIGTERM");
    await s.waitEvent("draining");
    s.release(barrier);
    await pending;
    const outcome = await s.stop();
    assert.notEqual(outcome.code, 0);
  } finally {
    await s.cleanup();
    await pending;
  }
});
