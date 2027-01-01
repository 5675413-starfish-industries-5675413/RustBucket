import assert from "node:assert/strict";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
export function verifyAdaptive(cwd, env) {
  const app = join(cwd, "strings"),
    dir = join(cwd, "strings-bundle"),
    file = "string.ts",
    profile = join(cwd, "strings-profile.json");
  const run = (...args) =>
    JSON.parse(
      execFileSync("rustbucket-implement", args, {
        cwd,
        env,
        timeout: 180000,
        encoding: "utf8",
      }),
    );
  mkdirSync(app);
  const source = String.raw`export const fold = (s:string)=>s.replace(/\s+/gu, " ");`;
  writeFileSync(join(app, file), source);
  writeFileSync(join(app, "package.json"), '{"type":"module"}');
  const { candidate } = run("batch", app, file, dir, "fold");
  const { verified } = run("build", app, dir, candidate, file);
  const measured = run("calibrate", app, dir, candidate, verified, profile);
  assert.deepEqual(
    run("audit-profile", profile, measured.profile),
    measured.rules,
  );
  run("apply", app, dir, candidate, verified);
  try {
    execFileSync(
      process.execPath,
      [
        "--import",
        join(dir, "route.mjs"),
        "--input-type=module",
        "-e",
        String.raw`import {fold} from './string.ts';import assert from 'node:assert/strict';assert.equal(fold("a  b\nc"),"a b c");`,
      ],
      {
        cwd: app,
        env: {
          ...env,
          RB_BATCH_MODE: "adaptive",
          RB_PROFILE_FILE: profile,
          RB_PROFILE_PIN: measured.profile,
          RB_CANDIDATE_PIN: candidate,
          RB_VERIFIED_PIN: verified,
          RB_GENERATED_TRACE: join(cwd, "fold.jsonl"),
        },
      },
    );
    assert.equal(
      JSON.parse(readFileSync(join(cwd, "fold.jsonl"))).fold.small,
      1,
    );
  } finally {
    run("rollback", app, dir, candidate);
  }
  assert.equal(readFileSync(join(app, file), "utf8"), source);
  return { ...measured, restored: true };
}
