import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";

// Sign only the packaging copy. Keep the raw compiler receipt intact.
const root = resolve(process.argv[2], "app/ffmpeg/darwin-arm64/rustbucket");
const binary = join(root, "native.node");
const receipt = join(root, "build.json");
const build = JSON.parse(readFileSync(receipt));
const digest = () =>
  createHash("sha256").update(readFileSync(binary)).digest("hex");
assert.equal(digest(), build.sha256);
execFileSync("/usr/bin/codesign", [
  "--force",
  "--sign",
  "-",
  "--options",
  "runtime",
  "--timestamp=none",
  binary,
]);
execFileSync("/usr/bin/codesign", ["--verify", "--strict", binary]);
const signed = { ...build, compilerSha256: build.sha256, sha256: digest() };
writeFileSync(receipt, JSON.stringify(signed, null, 2) + "\n");
console.log(JSON.stringify(signed));
