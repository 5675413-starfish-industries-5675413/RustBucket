import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const sha = (x) => createHash("sha256").update(x).digest("hex");
export function configure(root) {
  const fixture = (text) => ({ text, digest: sha(text) });
  return {
    app: join(root, "app"),
    base: join(root, "base"),
    file: "normalize.ts",
    module: "normalize.ts",
    exports: ["clean"],
    jobs: [
      {
        id: "trim",
        horizon: 1000,
        train: fixture("  one  "),
        validate: fixture("\ufefftwo 🌏\t"),
      },
    ],
  };
}
// This example uses Node's native TypeScript support.
export function build() {}
export function verify({ app, env }) {
  execFileSync(process.execPath, ["test.mjs"], {
    cwd: app,
    env,
    timeout: 10000,
  });
  return {
    passed: 2,
    failed: 0,
    titles: sha(readFileSync(join(app, "test.mjs"))),
  };
}
export function command({ fixture, dest }) {
  return ["run.mjs", fixture.text, dest];
}
export function inspect({ fixture, dest, stdout, stderr }) {
  const data = readFileSync(dest, "utf8");
  assert.equal(stdout + stderr, "");
  assert.equal(data, fixture.text.trim());
  return { persisted: sha(data) };
}
