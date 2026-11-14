import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Budget } from "../../services/typescript/src/admission.js";
import {
  decode,
  timestamp,
  querySql,
  validateQuery,
} from "../../services/typescript/src/validation.js";
import { config } from "../../services/typescript/src/config.js";
import { openStorage } from "../../services/typescript/src/workers/storage.js";
test("U01 permits cover count and aggregate bytes and reject double release", () => {
  const b = new Budget(2, 10);
  const first = b.acquire(8)!;
  assert.equal(b.acquire(3), undefined);
  const second = b.acquire(2)!;
  assert.equal(b.acquire(0), undefined);
  first();
  assert.equal(b.bytes, 2);
  assert.equal(b.count, 1);
  assert.throws(first, /Double/);
  second();
  assert.equal(b.count, 0);
  assert.equal(b.bytes, 0);
  assert.throws(() => b.acquire(-1));
  assert.throws(() => b.acquire(Number.MAX_SAFE_INTEGER + 1));
});
test("U02 repeated admission cycles do not leak permits", () => {
  const b = new Budget(4, 100);
  let seed = 12345;
  for (let i = 0; i < 10000; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const release = b.acquire(seed % 101);
    assert.ok(release);
    release();
  }
  assert.equal(b.bytes, 0);
  assert.equal(b.count, 0);
});
test("U03 duplicate scan is decoded, nested and safe for prototype keys", () => {
  assert.throws(() => decode(Buffer.from('{"a":{"x":1,"\\u0078":2}}')));
  assert.deepEqual(
    decode(Buffer.from('{"__proto__":{"safe":true},"a":[{"x":1},{"x":2}]}')),
    JSON.parse('{"__proto__":{"safe":true},"a":[{"x":1},{"x":2}]}'),
  );
  assert.throws(() => decode(Buffer.from('{"m":"\\ud800"}')));
  assert.deepEqual(decode(Buffer.from('{"m":"\\ud83e\\udd80"}')), { m: "🦀" });
});
test("U04 dates reject normalization and suffix newlines", () => {
  assert.equal(timestamp("2023-02-29T00:00:00Z"), undefined);
  assert.equal(timestamp("2024-02-29T00:00:00Z\n"), undefined);
  assert.equal(timestamp("1970-01-01T00:00:00.001Z"), 1);
  assert.equal(timestamp("9999-12-31T23:59:59.999Z"), 253402300799999);
});
test("U05 query SQL binds every supplied value", () => {
  const q = validateQuery(
    "service=checkout&level=error&from=1970-01-01T00%3A00%3A00Z&to=1970-01-01T00%3A00%3A01Z&limit=2",
  );
  const result = querySql(q);
  assert.deepEqual(result.params, ["checkout", "error", 0, 1000, 2]);
  assert.ok(!result.sql.includes("checkout"));
  assert.match(result.sql, /timestamp_ms >= \? AND timestamp_ms < \?/);
  assert.match(result.sql, /id COLLATE BINARY DESC LIMIT \?$/);
});
test("U06 config rejects invalid ports, memory DB, and non-loopback binding", () => {
  for (const env of [
    { PORT: "-1" },
    { PORT: "1.1" },
    { PORT: "65536" },
    { HOST: "0.0.0.0" },
    { DB_PATH: ":memory:" },
  ])
    assert.throws(() => config(env));
  assert.equal(config({ PORT: "0" }).port, 0);
});
test("U07 existing incompatible schema is refused without repair", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "rustbucket-unit-"));
  try {
    const path = join(scratch, "test.db");
    const db = new Database(path);
    db.exec("CREATE TABLE logs(id TEXT); PRAGMA user_version=1");
    db.close();
    assert.throws(
      () =>
        openStorage(path, readFileSync("storage/schema.sql", "utf8"), false),
      /schema/,
    );
    const check = new Database(path);
    assert.equal(check.prepare("PRAGMA table_info(logs)").all().length, 1);
    check.close();
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
