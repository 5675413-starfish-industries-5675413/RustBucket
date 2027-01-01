import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { supported, verifyBuild } from "./platform.mjs";
import { lstatSync, readFileSync } from "node:fs";
export const digest = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
export const read = (name) =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
export function verifySources() {
  const { files, identity } = read("./manifest.json");
  for (const [name, expected] of Object.entries(files)) {
    assert.equal(
      digest(new URL(name, import.meta.url)),
      expected,
      "Binding source drift: " + name,
    );
  }
  return identity;
}

// Installed wrappers pin one companion. Never load an arbitrary package entry point.
export function resolveArtifact() {
  const identity = verifySources();
  const manifest = read("./manifest.json");
  let file, build;
  if (manifest.schema === "rustbucket/prebuilt-v1") {
    const { companion } = manifest;
    build = manifest.build;
    supported(build.target);
    verifyBuild(build, identity);
    const require = createRequire(import.meta.url);
    const metadata = require.resolve(companion.name + "/package.json");
    assert.equal(
      digest(metadata),
      companion.manifestSha256,
      "Native package drift",
    );
    file = join(dirname(metadata), "native.node");
  } else {
    assert.equal(manifest.schema, "rustbucket/binding-v1");
    build = read("./build.json");
    verifyBuild(build, identity);
    file = fileURLToPath(new URL("./native.node", import.meta.url));
  }
  assert.ok(lstatSync(file).isFile(), "Expected regular addon");
  assert.equal(digest(file), build.sha256, "Native artifact drift");
  return { identity, file };
}
