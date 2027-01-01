import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { cpSync, readFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { binding } from "../../dist/distribution/bind.js";
const root = resolve(process.argv[2]);
const source = import.meta.dirname;
const electron = join(
  root,
  "app/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
);
for (const kind of ["node", "desktop"]) {
  const dir = join(root, kind);
  const make = (mode) =>
    binding(
      mode,
      join(source, "contract.ts"),
      join(source, "component.rs"),
      dir,
    );
  const gen = await make("generate");
  const command = kind === "node" ? process.execPath : electron;
  const build = JSON.parse(
    execFileSync(command, ["build.mjs"], {
      cwd: dir,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "inherit"],
      timeout: 300000,
    }),
  );
  assert.equal((await make("check")).identity, build.identity);
  assert.equal(build.identity, gen.identity);
  assert.equal(build.target.node, kind === "node" ? "26.13.1" : "24.22.0");
  console.log(JSON.stringify({ kind, ...build }));
  if (kind === "desktop") {
    const dest = join(root, "app/ffmpeg/darwin-arm64/rustbucket");
    mkdirSync(dest);
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json")));
    for (const file of [
      ...Object.keys(manifest.files),
      "manifest.json",
      "build.json",
      "native.node",
    ])
      cpSync(join(dir, file), join(dest, file));
  }
}
