import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export function verifySelector(cwd, env) {
  const example = join(
    cwd,
    "node_modules/@rustbucket/migration/examples/migration/strategy",
  );
  const dir = join(cwd, "strategy");
  execFileSync(process.execPath, [join(example, "setup.mjs"), dir], {
    cwd,
    env,
  });
  const run = (...args) =>
    JSON.parse(
      execFileSync("rustbucket-implement", args, {
        cwd,
        env,
        timeout: 300000,
        stdio: ["ignore", "pipe", "inherit"],
      }),
    );
  const result = run(
    "qualify",
    join(example, "adapter.mjs"),
    dir,
    join(dir, "run"),
  );
  const decisions = run(
    "audit-qualification",
    join(dir, "run/evidence.json"),
    result.pin,
  );
  assert.ok(result.restored);
  assert.deepEqual(decisions, result.decisions);
  assert.equal(decisions[0].selected, "original");
  assert.deepEqual(
    readFileSync(join(dir, "app/normalize.ts")),
    readFileSync(join(dir, "base/normalize.ts")),
  );
  return result;
}
