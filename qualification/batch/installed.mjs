import assert from "node:assert/strict";
import { join } from "node:path";
import {
  copyFileSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
export function verifyBatch(cwd, env) {
  const command = (...args) =>
    JSON.parse(
      execFileSync("rustbucket-implement", args, {
        cwd,
        env,
        encoding: "utf8",
        timeout: 300000,
        stdio: ["ignore", "pipe", "inherit"],
      }),
    );
  const app = join(cwd, "numeric"),
    bundle = join(cwd, "batch");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ type: "module" }));
  const source = join(app, "numeric.ts");
  const fixture = join(import.meta.dirname, "numeric.ts");
  copyFileSync(fixture, source);
  copyFileSync(fixture, join(app, "original.ts"));
  const review = command("inspect", app, "numeric.ts");
  const names = review.candidates.map((x) => x.name);
  assert.deepEqual(names, ["deviations", "energy"]);
  const { candidate } = command("batch", app, "numeric.ts", bundle, ...names);
  const { verified, results } = command(
    "build",
    app,
    bundle,
    candidate,
    "numeric.ts",
  );
  command("apply", app, bundle, candidate, verified);
  const probes = {};
  function check(mode) {
    return JSON.parse(
      execFileSync(
        process.execPath,
        [join(import.meta.dirname, "numbers.mjs"), app, bundle, mode],
        {
          cwd,
          env: {
            ...env,
            RB_CANDIDATE_PIN: candidate,
            RB_VERIFIED_PIN: verified,
            RB_BATCH_MODE: "auto",
          },
          encoding: "utf8",
          timeout: 30000,
        },
      ),
    );
  }
  try {
    probes.active = check("active");
    renameSync(
      join(bundle, "energy/binding/native.node"),
      join(cwd, "unavailable.node"),
    );
    probes.missing = check("missing");
  } finally {
    command("rollback", app, bundle, candidate);
  }
  assert.deepEqual(readFileSync(source), readFileSync(fixture));
  return { candidate, verified, results, probes, restored: true };
}
