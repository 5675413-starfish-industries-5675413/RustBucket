/** Record maintenance variants separately; never overwrite frozen baseline evidence. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { batch, event } from "../tests/fixtures/events.js";
import { inspect } from "../tests/harness/inspect.js";
import { Service } from "../tests/harness/process.js";

const output = process.argv[2];
assert(
  output,
  "Supply a new output path; existing evidence is never overwritten",
);
const command = async (...args: string[]) =>
  (await promisify(execFile)(args[0]!, args.slice(1))).stdout.trim();
const baselineRef = "baseline/rust-equivalent-v1";
const baseline = JSON.parse(
  await command(
    "git",
    "show",
    `${baselineRef}:docs/evidence/rust-runtime.json`,
  ),
) as {
  hashes: Record<string, string>;
  storage: { role: string; metadata: unknown }[];
};
const metadata = JSON.parse(
  await command(
    "cargo",
    "metadata",
    "--locked",
    "--no-deps",
    "--format-version",
    "1",
  ),
) as { packages: { name: string; version: string }[] };
const packageVersion = metadata.packages.find(
  (x) => x.name === "rustbucket",
)?.version;
const variants: Record<string, string> = {
  "0.1.1": "M1-maintenance-time-0.3.55",
  "0.1.2": "M2-maintenance-pin-project-lite-0.2.19",
};
assert(
  packageVersion && variants[packageVersion],
  "Unknown maintenance version",
);
const variant = variants[packageVersion];
const service = await Service.start({
  command: resolve("target/release/rustbucket"),
  args: [],
});
try {
  assert.equal(
    (
      await service.request(
        "POST",
        "/v1/logs",
        batch([event("maintenance-evidence")]),
      )
    ).status,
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
        JSON.parse(line) as { event: string; role: string; metadata: unknown },
    )
    .filter((x) => x.event === "storage_ready");
  assert.equal(storage.length, 2);
  for (const current of storage) {
    assert.deepEqual(
      current.metadata,
      baseline.storage.find((x) => x.role === current.role)?.metadata,
    );
  }
  const paths = [
    "target/release/rustbucket",
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    "services/rust/Cargo.toml",
    "storage/schema.sql",
    "spec/hashes.json",
    ...(await readdir("services/rust/src"))
      .filter((x) => x.endsWith(".rs"))
      .sort()
      .map((x) => `services/rust/src/${x}`),
    "services/rust/tests/calendar_compatibility.rs",
  ];
  const hashes: Record<string, string> = {};
  for (const path of paths) {
    hashes[path] = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  }
  const binary = "target/release/rustbucket";
  assert.notEqual(hashes[binary], baseline.hashes[binary]);
  const result = {
    variant,
    packageVersion,
    scope:
      "Production correctness/build provenance only; not measured B and not a performance result",
    baselineRef,
    baselineCommit: await command("git", "rev-parse", baselineRef),
    sourceParentCommit: await command("git", "rev-parse", "HEAD"),
    worktreeDirty: (await command("git", "status", "--porcelain")).length > 0,
    recordedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    compiler: await command("rustc", "--version", "--verbose"),
    buildCommand: "cargo build --locked --release",
    faultInjection: false,
    environmentFlags: {
      RUSTFLAGS: process.env.RUSTFLAGS ?? null,
      CARGO_ENCODED_RUSTFLAGS: process.env.CARGO_ENCODED_RUSTFLAGS ?? null,
    },
    baselineBinarySha256: baseline.hashes[binary],
    hashes,
    nativeStorageMetadataMatchesFrozenB: true,
    storage,
    database,
  };
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", {
    flag: "wx",
  });
  console.log(
    `Recorded ${variant} provenance to ${output}; frozen evidence untouched.`,
  );
} finally {
  await service.cleanup();
}
