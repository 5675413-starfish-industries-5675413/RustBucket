// Package only the pinned JS dependency tree. Keep the ordinary archive lean.
import assert from "node:assert/strict";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
const offline = join(out, "offline");
mkdirSync(offline);
const stage = join(offline, "package");
cpSync(join(out, "package"), stage, { recursive: true });
const read = (p) => JSON.parse(readFileSync(p));
const manifest = read(join(stage, "package.json"));
const lock = read(join(stage, "npm-shrinkwrap.json"));
const paths = Object.keys(lock.packages).filter(Boolean);
assert.ok(
  paths.length &&
    paths.every(
      (p) =>
        /^node_modules\/(?:@[\w-]+\/)?[\w-]+$/.test(p) &&
        lock.packages[p].integrity?.startsWith("sha512-"),
    ),
);
const npm = (...args) =>
  execFileSync("npm", args, {
    cwd: stage,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 4194304,
  });
npm("ci", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund");
manifest.bundleDependencies = Object.keys(manifest.dependencies);
writeFileSync(
  join(stage, "package.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
const [info] = JSON.parse(
  npm("pack", "--ignore-scripts", "--json", "--pack-destination", offline),
);
const files = new Set(info.files.map((f) => f.path));
for (const path of paths) {
  assert.equal(
    read(join(stage, path, "package.json")).version,
    lock.packages[path].version,
  );
  assert.ok(
    files.has(path + "/package.json") && files.has(path + "/LICENSE"),
    "missing dependency or license: " + path,
  );
}
for (const path of files) {
  assert.ok(!/\.(node|dylib|so|dll|exe)$/.test(path));
  if (path.startsWith("node_modules/"))
    assert.ok(
      paths.some((p) => path.startsWith(p + "/")),
      "unlocked package",
    );
}
for (const path of files) {
  if (
    path !== "README.md" &&
    !(path.startsWith("docs/") && path.endsWith(".md"))
  )
    continue;
  const md = readFileSync(join(stage, path), "utf8");
  for (const [, target] of md.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:https?:|#)/.test(target)) continue;
    const local = join(path, "..", target.split("#")[0]);
    assert.ok(
      files.has(local),
      "Broken packaged link in " + path + " to " + target,
    );
  }
}
const lean = read(join(out, "pack.json"));
for (const f of lean.files)
  assert.ok(files.has(f.path), "missing file: " + f.path);
const filename = info.filename.replace(/\.tgz$/, "-offline.tgz");
renameSync(join(offline, info.filename), join(out, filename));
writeFileSync(
  join(out, "offline.json"),
  JSON.stringify({ ...info, filename }, null, 2) + "\n",
  { flag: "wx" },
);
const sums = [lean.filename, filename]
  .map(
    (f) =>
      createHash("sha256")
        .update(readFileSync(join(out, f)))
        .digest("hex") +
      "  " +
      f +
      "\n",
  )
  .join("");
writeFileSync(join(out, "SHA256SUMS"), sums, { flag: "wx" });
console.log(sums.trim());
