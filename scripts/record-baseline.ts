import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Service } from "../tests/harness/process.js";
import { inspect } from "../tests/harness/inspect.js";
import { batch, event } from "../tests/fixtures/events.js";
import assert from "node:assert/strict";
const s = await Service.start();
try {
  const e = event("evidence-001");
  assert.equal((await s.request("POST", "/v1/logs", batch([e]))).status, 201);
  assert.equal((await s.stop()).code, 0);
  const db = await inspect(s.db);
  assert.equal(db.rows.length, 1);
  assert.equal(db.integrity, "ok");
  const storage = s.diagnostics
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { event: string })
    .filter((x) => x.event === "storage_ready");
  assert.equal(storage.length, 2);
  const hashes: Record<string, string> = {};
  for (const path of [
    ...(await readdir("services/typescript/dist", { recursive: true }))
      .filter((p) => p.endsWith(".js"))
      .sort()
      .map((p) => `services/typescript/dist/${p}`),
    "package-lock.json",
    "storage/schema.sql",
    "spec/hashes.json",
  ])
    hashes[path] = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  await mkdir("docs/evidence", { recursive: true });
  await writeFile(
    "docs/evidence/typescript-runtime.json",
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        storage,
        inspection: db,
        hashes,
        scope: "Single production persistence verification; not a benchmark.",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "Recorded native SQLite metadata, persisted event, integrity and hashes.",
  );
} finally {
  await s.cleanup();
}
