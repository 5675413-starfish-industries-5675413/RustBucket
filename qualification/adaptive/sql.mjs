import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
export const root = resolve(process.argv[2]);
export const path = (f) => join(root, f);
export const json = (f) => JSON.parse(readFileSync(path(f)));
export const save = (f, v) =>
  writeFileSync(path(f), JSON.stringify(v, null, 2) + "\n", { flag: "wx" });
export function command(action) {
  const args = [action, path("app"), path("sql"), json("sql.json").candidate];
  if (action === "apply") args.push(json("sqlcheck.json").verified);
  return JSON.parse(
    execFileSync(process.execPath, [
      resolve("distribution/implement/cli.mjs"),
      ...args,
    ]),
  );
}
export function environment(mode, trace) {
  const env = { ...process.env };
  for (const k of Object.keys(env))
    if (k.startsWith("RB_") || k === "NODE_OPTIONS") delete env[k];
  if (mode === "adaptive" || mode === "lazy")
    Object.assign(env, {
      RB_CANDIDATE_PIN: json("sql.json").candidate,
      RB_VERIFIED_PIN: json("sqlcheck.json").verified,
      RB_BATCH_MODE: mode,
      RB_SQL_BUNDLE: path("sql"),
      RB_GENERATED_TRACE: trace,
      RB_PROFILE_PIN: json("sql-pin.json").profile,
      RB_PROFILE_FILE: path("sql-profile.json"),
      NODE_OPTIONS: "--import=" + pathToFileURL(path("sql/route.mjs")),
    });
  return env;
}
export function suite(mode) {
  const patched = ["lazy", "adaptive"].includes(mode);
  const file = path(mode + ".json"),
    trace = path(mode + ".jsonl");
  execFileSync(
    process.execPath,
    [
      "node_modules/jest/bin/jest.js",
      "--runInBand",
      "--json",
      "--outputFile=" + file,
      ...(patched
        ? ["--setupFiles=" + join(import.meta.dirname, "jest.cjs")]
        : []),
    ],
    {
      cwd: path("app"),
      env: environment(mode, trace),
      stdio: "inherit",
      timeout: 180000,
    },
  );
  const tests = (report) =>
    report.testResults
      .flatMap((s) =>
        s.assertionResults.map((t) => [
          s.name.slice(path("app/").length),
          t.fullName,
          t.status,
        ]),
      )
      .sort();
  const r = json(mode + ".json");
  assert.equal(r.success, true);
  assert.equal(r.numPassedTests, 5922);
  assert.equal(r.snapshot.matched, 63);
  assert.deepEqual(tests(r), tests(json("base.json")));
  if (patched) {
    const row = json(mode + ".jsonl");
    for (const state of Object.values(row)) {
      assert.equal(state.unavailable, false);
      if (mode === "lazy") assert.ok(state.calls > 0);
      else assert.ok(state.small > 0);
    }
  }
}
export function build() {
  execFileSync("pnpm", ["run", "build"], {
    cwd: path("app"),
    stdio: "inherit",
    timeout: 180000,
  });
}
