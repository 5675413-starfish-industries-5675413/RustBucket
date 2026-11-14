import { test } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Service, targetLaunch } from "../harness/process.js";
import { event, batch } from "../fixtures/events.js";
import { openStorage } from "../../services/typescript/src/workers/storage.js";
test("P01 production ignores fault configuration and has no test worker artifacts", async () => {
  const launch = targetLaunch();
  const s = await Service.start({
    ...launch,
    env: { RUSTBUCKET_FAULT: "during_transaction" },
  });
  try {
    assert.equal(
      (await s.request("POST", "/v1/logs", batch([event("production")])))
        .status,
      201,
    );
    assert.ok(!s.events.some((e) => e.event === "barrier"));
    assert.equal((await s.stop()).code, 0);
    assert.ok(
      !readdirSync("services/typescript/dist", { recursive: true }).some(
        (name) => String(name).includes("test-"),
      ),
    );
  } finally {
    await s.cleanup();
  }
});
test("P02 read-only database refuses writer startup", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "rustbucket-readonly-"));
  const path = join(scratch, "readonly.db");
  try {
    const { db } = openStorage(
      path,
      readFileSync("storage/schema.sql", "utf8"),
      false,
    );
    db.close();
    await chmod(path, 0o444);
    await assert.rejects(async () => {
      const unexpected = await Service.start(targetLaunch(), { db: path });
      await unexpected.cleanup();
    }, /exited/);
  } finally {
    await chmod(path, 0o600).catch(() => {});
    await rm(scratch, { recursive: true, force: true });
  }
});
