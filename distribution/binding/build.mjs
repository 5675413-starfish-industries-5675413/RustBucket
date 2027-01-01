import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { constants, copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { digest, verifySources } from "./integrity.mjs";

import { currentTarget } from "./platform.mjs";

const root = import.meta.dirname;
const ext = { darwin: "dylib", linux: "so" }[process.platform];
assert.ok(ext, "Unsupported binding build platform");
const identity = verifySources();
const compiler = execFileSync("rustc", ["--version"], {
  cwd: root,
  encoding: "utf8",
}).trim();
assert.match(compiler, /^rustc 1\.100\.0 /, "Use Rust 1.100.0");
const dir = join(root, "target");
execFileSync("cargo", ["build", "--locked", "--release", "--target-dir", dir], {
  cwd: root,
  stdio: "inherit",
  timeout: 240000,
});
assert.equal(verifySources(), identity);
const file = join(root, "native.node");
copyFileSync(
  join(dir, "release", "librustbucket_binding." + ext),
  file,
  constants.COPYFILE_EXCL,
);
const receipt = {
  compiler,
  target: currentTarget(),
  identity,
  sha256: digest(file),
  os: process.platform,
  arch: process.arch,
};
writeFileSync(
  join(root, "build.json"),
  JSON.stringify(receipt, null, 2) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify(receipt));
