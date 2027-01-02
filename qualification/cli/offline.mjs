import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join, delimiter } from "node:path";
import { createHash } from "node:crypto";
import { smoke } from "./installed.mjs";
const out = resolve(process.argv[2]);
const read = (path) => JSON.parse(readFileSync(path));
const info = read(join(out, "offline.json"));
const tar = join(out, info.filename);
assert.equal(
  "sha512-" + createHash("sha512").update(readFileSync(tar)).digest("base64"),
  info.integrity,
);
const cwd = realpathSync(mkdtempSync(join(tmpdir(), "rb-offline-")));
const env = {
  ...process.env,
  PATH: join(cwd, "tools/node_modules/.bin") + delimiter + process.env.PATH,
};
delete env.NODE_PATH;
delete env.NODE_OPTIONS;
execFileSync(
  "npm",
  [
    "install",
    "--prefix",
    "./tools",
    "--cache",
    "./empty-cache",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    tar,
  ],
  { cwd, env, timeout: 60000 },
);
const root = join(cwd, "tools/node_modules/@rustbucket/migration");
const manifest = read(join(root, "package.json"));
const lock = read(join(root, "npm-shrinkwrap.json"));
const deps = Object.keys(lock.packages).filter(Boolean);
for (const p of deps) {
  assert.equal(
    read(join(root, p, "package.json")).version,
    lock.packages[p].version,
  );
  assert.ok(readFileSync(join(root, p, "LICENSE")).length);
}
const sequence = process.argv.includes("--native-sequence")
  ? JSON.parse(
      execFileSync(
        process.execPath,
        [
          join(import.meta.dirname, "sequence-native.mjs"),
          join(out, "sequence-check"),
          join(root, "distribution/cli/main.mjs"),
        ],
        {
          timeout: 600000,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "inherit"],
        },
      ),
    )
  : undefined;
const result = {
  sequence,
  ...smoke(cwd, env, manifest),
  offline: true,
  bundled: deps.length,
};
writeFileSync(join(out, "offline-check.json"), JSON.stringify(result) + "\n", {
  flag: "wx",
});
console.log(JSON.stringify(result));
