import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { verify } from "./pilot.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "kit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = (name) => join(dir, name);
  const sha = (s) => createHash("sha256").update(s).digest("hex");
  const archive = "rustbucket-migration-0.15.0-offline.tgz";
  const files = {};
  mkdirSync(path("vendor"));
  for (const name of [
    "pilot.mjs",
    "LICENSE",
    "inventory.json",
    archive,
    "vendor/example.rs",
  ]) {
    writeFileSync(path(name), name);
    files[name] = sha(name);
  }
  const manifest = JSON.stringify({
    schema: "rustbucket/pilot-v1",
    package: archive,
    files,
  });
  writeFileSync(path("manifest.json"), manifest);
  const pin = sha(manifest);
  return { path, run: () => verify(dir, pin) };
}

test("a fully pinned kit verifies all regular files", (t) => {
  const { run } = fixture(t);
  assert.equal(run().files, 6);
});
test("a replaced manifest cannot authorize changed inputs", (t) => {
  const { path, run } = fixture(t);
  writeFileSync(path("manifest.json"), "{}");
  assert.throws(run, /manifest mismatch/);
});
test("changed Rust source fails before install", (t) => {
  const { path, run } = fixture(t);
  writeFileSync(path("vendor/example.rs"), "changed");
  assert.throws(run, /changed kit file/);
});
test("missing vendor file fails verification", (t) => {
  const { path, run } = fixture(t);
  rmSync(path("vendor/example.rs"));
  assert.throws(run, /incomplete kit/);
});
test("reject an extra hidden configuration", (t) => {
  const { path, run } = fixture(t);
  writeFileSync(path(".npmrc"), "");
  assert.throws(run, /unexpected kit file/);
});
test("reject symlinks without following them", (t) => {
  const { path, run } = fixture(t);
  rmSync(path("LICENSE"));
  symlinkSync(path("missing"), path("LICENSE"));
  assert.throws(run, /bounded regular file/);
});
test("reject hard-linked inputs", (t) => {
  const { path, run } = fixture(t);
  const extra = path("linked");
  linkSync(path("LICENSE"), extra);
  assert.throws(run, /bounded regular file/);
});
test("reject a vendor directory replaced with a link", (t) => {
  const { path, run } = fixture(t);
  renameSync(path("vendor"), path("z"));
  symlinkSync("z", path("vendor"));
  assert.throws(run, /unexpected kit file/);
});
