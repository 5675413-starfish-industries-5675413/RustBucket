// Extract only the pinned archive into a new short path for Unix socket tests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
const bytes = readFileSync(process.argv[2]);
assert.equal(
  createHash("sha256").update(bytes).digest("hex"),
  "80e7806164ff700a149ad910332abd64e7d40d242d8e803e63586079863480f4",
);
assert.equal(
  execFileSync("pnpm", ["--version"], { encoding: "utf8" }).trim(),
  "10.28.0",
);
const root = realpathSync(mkdtempSync("/tmp/rbtd-")),
  app = join(root, "app");
mkdirSync(app);
execFileSync("tar", ["-xzf", "-", "--strip-components=1"], {
  cwd: app,
  input: bytes,
});
execFileSync("pnpm", ["install", "--ignore-scripts", "--frozen-lockfile"], {
  cwd: app,
  stdio: ["ignore", 2, 2],
  timeout: 240000,
});
writeFileSync(
  join(root, "rustbucket-disposable"),
  "6d8c856bbb46b089371952981f113c3e318818fd",
);
console.log(app);
