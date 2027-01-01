import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export function verifyPlans(cwd, env, adaptive) {
  const dir = join(cwd, "strings-bundle");
  const profile = join(cwd, "strings-profile.json");
  const p = JSON.parse(readFileSync(profile));
  const args = [
    "plan-route",
    dir,
    p.candidate,
    p.verified,
    profile,
    adaptive.profile,
  ];
  const run = (args) =>
    JSON.parse(
      execFileSync("rustbucket-implement", args, {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 30000,
      }),
    );
  const plan = run(args);
  assert.throws(() => run(args.with(-1, "0".repeat(64))));
  if (adaptive.rules.fold.threshold === null) {
    assert.equal(plan.mode, "original");
    assert.deepEqual(plan.nodeOptions, []);
    assert.deepEqual(plan.env, {});
  } else assert.equal(plan.mode, "observe");
  const launch = [
    ...plan.nodeOptions,
    "--input-type=module",
    "-e",
    `import {fold} from "./string.ts";console.log(fold("a    b"))`,
  ];
  assert.equal(
    execFileSync(process.execPath, launch, {
      cwd: join(cwd, "strings"),
      env: { ...env, ...plan.env },
      encoding: "utf8",
    }),
    "a b\n",
  );
  return {
    mode: plan.mode,
    options: plan.nodeOptions.length,
    badPinRejected: true,
  };
}
