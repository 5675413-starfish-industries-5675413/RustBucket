import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  mkdir,
  symlink,
  access,
  rm,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { discover } from "../../scripts/migration/discovery.js";
import { unseal } from "../../scripts/migration/assessment.js";

async function project() {
  const root = await mkdtemp(join(tmpdir(), "rustbucket-inventory-"));
  await mkdir(join(root, "src"));
  return root;
}
test("discovery derives inventory and unambiguous manifest hints without execution", async (t) => {
  const dir = await project();
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      bin: { app: "lib/cli.js" },
      exports: {
        ".": { import: "./dist/index.js", types: "./dist/index.d.ts" },
      },
      scripts: { prepare: "touch marker" },
    }),
  );
  for (const p of [
    "src/cli.ts",
    "src/index.ts",
    "src/index.d.ts",
    "package-lock.json",
    ".env",
    "bun.lockb",
  ])
    await writeFile(join(dir, p), "throw Error('never run')");
  for (const p of ["dist", "node_modules", ".git"]) {
    await mkdir(join(dir, p));
    await writeFile(join(dir, p, "excluded.ts"), "");
  }
  await symlink("src", join(dir, "alias"));
  const a = await discover(dir, join(dir, "out"));
  assert.deepEqual(a.inventory, {
    entries: ["src/cli.ts", "src/index.ts"],
    manifests: ["package.json"],
    sources: ["src/cli.ts", "src/index.d.ts", "src/index.ts"],
    locks: ["package-lock.json"],
  });
  assert.deepEqual(a.skipped, [
    ".env",
    ".git",
    "alias",
    "bun.lockb",
    "dist",
    "node_modules",
  ]);
  assert.equal(a.reviewRequired, true);
  assert.deepEqual(await unseal(join(dir, "out")), a);
  await assert.rejects(access(join(dir, "marker")));
  await assert.rejects(discover(dir, join(dir, "out")), /EEXIST/);
});
test("discovery keeps ambiguous paths, wildcards and out-of-tree declarations unresolved", async (t) => {
  const dir = await project();
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      main: "../outside.js",
      exports: ["./dist/cli.js", "./*.js", "/tmp/source.ts"],
    }),
  );
  for (const p of ["cli.ts", "cli.tsx", "main.ts"])
    await writeFile(join(dir, "src", p), "");
  const a = await discover(dir, join(dir, "out"));
  assert.deepEqual(
    a.hints.map((h) => h.candidates),
    [[], ["src/cli.ts", "src/cli.tsx"], [], []],
  );
  assert.deepEqual(a.inventory.entries, []);
});
test("discovery handles an unambiguous conventional entry and rejects malformed manifests", async (t) => {
  const dir = await project();
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "src/main.mts"), "");
  const a = await discover(dir, join(dir, "out"));
  assert.deepEqual(a.inventory.entries, ["src/main.mts"]);
  await writeFile(join(dir, "package.json"), '{"main":"a","main":"b"}');
  await assert.rejects(discover(dir, join(dir, "bad")));
  await assert.rejects(access(join(dir, "bad")));
});
