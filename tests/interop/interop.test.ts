import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Service, type Launch } from "../harness/process.js";
import { inspect } from "../harness/inspect.js";
import { batch, event, canonical, type Event } from "../fixtures/events.js";

const typescript: Launch = {
  command: process.execPath,
  args: [resolve("services/typescript/dist/main.js")],
};
const rust: Launch = {
  command: resolve("target/release/rustbucket"),
  args: [],
};
const ordered = (events: Event[]) =>
  events
    .map(canonical)
    .sort(
      (a, b) =>
        Date.parse(b.timestamp) - Date.parse(a.timestamp) ||
        (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    );

test("I01 TS -> Rust -> TS handoff preserves exact rows, schema and uniqueness", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rustbucket-interop-"));
  const db = join(directory, "shared.db");
  const a = [
    event("ts-A", {
      timestamp: "1970-01-01T00:00:00.001Z",
      message: "🦀 café",
    }),
    event("ts-z"),
    event("ts-a"),
  ];
  const b = [
    event("rust-A", { timestamp: "9999-12-31T23:59:59.999Z" }),
    event("rust-z", { message: "漢字\u0000" }),
  ];
  let current: Service | undefined;
  try {
    current = await Service.start(typescript, { db });
    assert.equal(
      (await current.request("POST", "/v1/logs", batch(a))).status,
      201,
    );
    assert.equal((await current.stop()).code, 0);
    await current.cleanup();
    const before = await inspect(db);
    assert.equal(before.integrity, "ok");
    assert.equal(before.rows.length, a.length);
    current = await Service.start(rust, { db });
    assert.deepEqual((await current.request("GET", "/v1/logs")).body, {
      events: ordered(a),
    });
    assert.equal(
      (await current.request("POST", "/v1/logs", batch([a[0]!]))).status,
      409,
    );
    assert.equal(
      (await current.request("POST", "/v1/logs", batch(b))).status,
      201,
    );
    assert.equal((await current.stop()).code, 0);
    await current.cleanup();
    const middle = await inspect(db);
    assert.deepEqual(middle.indexes, before.indexes);
    assert.equal(middle.user_version, before.user_version);
    assert.equal(middle.rows.length, a.length + b.length);
    assert.equal(middle.integrity, "ok");
    current = await Service.start(typescript, { db });
    assert.deepEqual((await current.request("GET", "/v1/logs")).body, {
      events: ordered([...a, ...b]),
    });
    assert.equal(
      (
        await current.request(
          "POST",
          "/v1/logs",
          batch([event("rollback-new"), b[0]!]),
        )
      ).status,
      409,
    );
    assert.equal((await current.stop()).code, 0);
    await current.cleanup();
    const after = await inspect(db);
    assert.deepEqual(after.rows, middle.rows);
    assert.deepEqual(
      after.rows,
      ordered([...a, ...b]).map(({ timestamp, ...e }) => ({
        ...e,
        timestamp_ms: Date.parse(timestamp),
      })),
    );
    assert.equal(after.integrity, "ok");
    assert.equal(after.page_size, 4096);
    assert.equal(after.journal_mode, "wal");
  } finally {
    await current?.cleanup();
    await rm(directory, { recursive: true, force: true });
  }
});

test("I02 Rust production entrypoint cannot activate fault hooks through environment", async () => {
  const service = await Service.start({
    ...rust,
    env: { RUSTBUCKET_FAULT: "during_transaction" },
  });
  try {
    assert.equal(
      (
        await service.request(
          "POST",
          "/v1/logs",
          batch([event("production-rust")]),
        )
      ).status,
      201,
    );
    assert.ok(!service.events.some((e) => e.event === "barrier"));
    assert.equal((await service.stop()).code, 0);
  } finally {
    await service.cleanup();
  }
});
