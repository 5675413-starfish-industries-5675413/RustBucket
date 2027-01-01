import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { hash, sha } from "../../distribution/decision/protocol.mjs";
export const here = import.meta.dirname,
  prior = resolve(here, "../typedoc");
export const cli = resolve(here, "../../distribution/implement/cli.mjs");
export const json = (p) => JSON.parse(readFileSync(p));
export function save(p, data) {
  writeFileSync(p, JSON.stringify(data) + "\n", { flag: "wx", mode: 0o600 });
  return sha(readFileSync(p));
}
export const call = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, args, {
      timeout: 450000,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }) || "null",
  );
export const rows = (path) =>
  existsSync(path)
    ? readFileSync(path, "utf8")
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x))
    : [];
export function envFor(arm, out, trace) {
  const env = { ...process.env, NODE_OPTIONS: "--no-experimental-strip-types" };
  delete env.NODE_PATH;
  delete env.NODE_COMPILE_CACHE;
  delete env.NODE_V8_COVERAGE;
  const preload = (file) =>
    (env.NODE_OPTIONS += " --import=" + pathToFileURL(file));
  if (arm === "generated") {
    const { candidate, verified } = json(join(out, "pins.json"));
    Object.assign(env, {
      RB_GENERATED_TRACE: trace,
      RB_CANDIDATE_PIN: candidate,
      RB_VERIFIED_PIN: verified,
    });
    preload(join(out, "bundle/route.mjs"));
  }
  if (arm === "scorer") {
    Object.assign(env, { RB_TRACE: trace, RB_PROJECT: join(out, "score") });
    preload(join(prior, "bridge.mjs"));
  }
  return env;
}
export function tests(app) {
  const root = join(app, "src");
  const files = readdirSync(root, { recursive: true })
    .filter((f) => /\.test\.tsx?$/.test(f))
    .sort();
  assert.equal(files.length, 48);
  const digest = hash(files.map((f) => [f, sha(readFileSync(join(root, f)))]));
  assert.equal(
    digest,
    "6e06497e0224df1379332a8f0ed406a5eafe9db6b5c2ad3b296c751ef520bf80",
  );
  return digest;
}
export function verify(app, out, arm) {
  const root = dirname(app);
  const trace = join(root, arm + "-calls.jsonl");
  const file = join(root, arm + "-mocha.json");
  const plain = envFor("original", out, trace);
  function run(args, env) {
    execFileSync("pnpm", ["run", ...args], {
      cwd: app,
      env,
      timeout: 240000,
      stdio: ["ignore", "inherit", "inherit"],
    });
  }
  const files = tests(app);
  run(["build"], plain);
  run(
    ["test:full", "--reporter", "json", "--reporter-option", "output=" + file],
    envFor(arm, out, trace),
  );
  const report = json(file);
  const { passes, pending, failures } = report.stats;
  assert.deepEqual([passes, pending, failures], [1059, 4, 0]);
  const titles = hash(
    [report.passes, report.pending].map((set) =>
      set.map((t) => t.fullTitle).sort(),
    ),
  );
  assert.equal(titles, json(join(out, "baseline.json")).titles);
  assert.equal(tests(app), files);
  const calls = rows(trace);
  if (arm === "generated")
    for (const name of ["escapeHtml", "escapeRegExp"])
      assert.ok(calls.some((r) => r[name].calls > 0));
  else assert.equal(calls.length, 0);
  save(join(out, arm + "-suite.json"), {
    passes,
    pending,
    failures,
    files,
    titles,
    calls,
  });
}
export function restore(app, out) {
  const { candidate } = json(join(out, "pins.json"));
  call(cli, "rollback", app, join(out, "bundle"), candidate);
  verify(app, out, "rollback");
}
