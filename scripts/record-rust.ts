import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { Service } from "../tests/harness/process.js";
import { inspect } from "../tests/harness/inspect.js";
import { event, batch } from "../tests/fixtures/events.js";
const service = await Service.start({
  command: resolve("target/release/rustbucket"),
  args: [],
});
try {
  assert.equal(
    (await service.request("POST", "/v1/logs", batch([event("rust-evidence")])))
      .status,
    201,
  );
  assert.equal((await service.stop()).code, 0);
  const database = await inspect(service.db);
  assert.equal(database.integrity, "ok");
  assert.equal(database.rows.length, 1);
  const storage = service.diagnostics
    .split("\n")
    .filter(Boolean)
    .map(
      (line) =>
        JSON.parse(line) as {
          event: string;
          role: string;
          metadata: {
            version: string;
            settings: Record<string, unknown>;
            compileOptions: { compile_options: string }[];
          };
        },
    )
    .filter((x) => x.event === "storage_ready");
  assert.equal(storage.length, 2);
  const typescript = JSON.parse(
    await readFile("docs/evidence/typescript-runtime.json", "utf8"),
  ) as { storage: typeof storage };
  const comparison = storage.map((r) => {
    const t = typescript.storage.find((x) => x.role === r.role)!;
    assert.deepEqual(r.metadata.settings, t.metadata.settings);
    const a = new Set(t.metadata.compileOptions.map((x) => x.compile_options)),
      b = new Set(r.metadata.compileOptions.map((x) => x.compile_options));
    return {
      role: r.role,
      typescriptVersion: t.metadata.version,
      rustVersion: r.metadata.version,
      settingsEqual: true,
      onlyTypescript: [...a].filter((x) => !b.has(x)).sort(),
      onlyRust: [...b].filter((x) => !a.has(x)).sort(),
    };
  });
  const hashes: Record<string, string> = {};
  for (const path of [
    "target/release/rustbucket",
    "Cargo.lock",
    "storage/schema.sql",
    "spec/hashes.json",
  ])
    hashes[path] = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  const compiler = (
    await promisify(execFile)("rustc", ["--version", "--verbose"])
  ).stdout.trim();
  await writeFile(
    "docs/evidence/rust-runtime.json",
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        platform: process.platform,
        arch: process.arch,
        compiler,
        storage,
        database,
        hashes,
        scope: "Production correctness metadata; not a benchmark.",
      },
      null,
      2,
    ) + "\n",
  );
  await writeFile(
    "docs/evidence/sqlite-comparison.json",
    JSON.stringify(comparison, null, 2) + "\n",
  );
  console.log(JSON.stringify(comparison, null, 2));
} finally {
  await service.cleanup();
}
