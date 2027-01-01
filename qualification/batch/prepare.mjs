import assert from "node:assert/strict";
import { join, dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import {
  realpathSync,
  mkdirSync,
  readFileSync,
  cpSync,
  existsSync,
} from "node:fs";
import {
  call,
  cli,
  tests,
  json,
  save,
  rows,
  prior,
} from "../implementation/common.mjs";
import { hash } from "../../distribution/decision/protocol.mjs";
import { pathToFileURL } from "node:url";
const app = realpathSync(process.argv[2]),
  root = dirname(app),
  out = resolve(process.argv[3]);
assert.equal(
  readFileSync(join(root, "rustbucket-disposable"), "utf8"),
  "6d8c856bbb46b089371952981f113c3e318818fd",
);
assert.equal(app, join(root, "app"));
mkdirSync(out, { mode: 0o700 });
const base = join(root, "base");
let baseline;
if (process.argv[4]) {
  baseline = json(process.argv[4]);
  assert.equal(baseline.files, tests(base));
  assert.equal(baseline.passes, 1059);
} else {
  baseline = call(join(prior, "verify.mjs"), "baseline", app, out);
  assert.ok(!existsSync(base));
  cpSync(app, base, { recursive: true, verbatimSymlinks: true });
}
save(join(out, "baseline.json"), baseline);
const bundle = join(out, "bundle");
const { candidate } = call(
  cli,
  "batch",
  app,
  "src/lib/utils-common/string.ts",
  bundle,
  "editDistance",
);
const checked = call(
  cli,
  "build",
  app,
  bundle,
  candidate,
  "dist/utils-common.js",
);
save(join(out, "pins.json"), { candidate, ...checked });
const patch = (name) =>
  execFileSync("git", ["apply", "--check", join(bundle, name + ".patch")], {
    cwd: app,
  });
patch("apply");
call(cli, "apply", app, bundle, candidate, checked.verified);
try {
  patch("rollback");
  const env = { ...process.env, NODE_OPTIONS: "--no-experimental-strip-types" };
  const pnpm = (args) =>
    execFileSync("pnpm", ["run", ...args], {
      env,
      cwd: app,
      stdio: "inherit",
      timeout: 240000,
    });
  pnpm(["build"]);
  const trace = join(root, "batch-suite.jsonl"),
    file = join(root, "batch-suite.json");
  assert.ok(!existsSync(trace));
  Object.assign(env, {
    RB_CANDIDATE_PIN: candidate,
    RB_VERIFIED_PIN: checked.verified,
    RB_BATCH_MODE: "auto",
    RB_GENERATED_TRACE: trace,
    NODE_OPTIONS:
      env.NODE_OPTIONS +
      " --import=" +
      pathToFileURL(join(bundle, "route.mjs")),
  });
  pnpm([
    "test:full",
    "--reporter",
    "json",
    "--reporter-option",
    "output=" + file,
  ]);
  const report = json(file);
  const { passes, pending, failures } = report.stats;
  const receipt = {
    passes,
    pending,
    failures,
    files: tests(app),
    titles: hash(
      [report.passes, report.pending].map((list) =>
        list.map((r) => r.fullTitle).sort(),
      ),
    ),
    trace: rows(trace),
  };
  for (const k of ["passes", "pending", "failures", "files", "titles"])
    assert.equal(receipt[k], baseline[k]);
  assert.ok(receipt.trace.some((t) => t.editDistance.native > 0));
  save(join(out, "suite.json"), receipt);
  console.log(JSON.stringify(receipt));
} catch (err) {
  call(cli, "rollback", app, bundle, candidate);
  throw err;
}
