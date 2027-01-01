import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  cpSync,
  realpathSync,
  readFileSync,
  existsSync,
} from "node:fs";
import assert from "node:assert/strict";
import {
  cli,
  prior,
  call,
  save,
  verify,
  restore,
  envFor,
  here,
  tests,
} from "./common.mjs";
const app = realpathSync(process.argv[2]),
  root = dirname(app),
  out = resolve(process.argv[3]);
const bundle = join(out, "bundle"),
  project = join(out, "score");
assert.equal(
  readFileSync(join(root, "rustbucket-disposable"), "utf8"),
  "6d8c856bbb46b089371952981f113c3e318818fd",
);
assert.equal(app, join(root, "app"));
mkdirSync(out, { mode: 0o700 });
const baseline = call(join(prior, "verify.mjs"), "baseline", app, project);
save(join(out, "baseline.json"), baseline);
for (const name of ["base", "score"]) {
  const target = join(root, name);
  assert.ok(!existsSync(target));
  cpSync(app, target, { recursive: true, verbatimSymlinks: true });
  tests(target);
}
call(join(prior, "prepare.mjs"), app, project);
const binding = join(project, "generated");
call(
  resolve(here, "../../dist/scripts/bind-migration.js"),
  "generate",
  join(prior, "contract.ts"),
  join(prior, "component.rs"),
  binding,
);
call(join(binding, "build.mjs"));
const scorer = call(
  join(prior, "verify.mjs"),
  "adoption",
  join(root, "score"),
  project,
);
for (const k of ["passes", "pending", "files", "titles", "observations"])
  assert.equal(scorer[k], baseline[k]);
save(join(out, "scorer-suite.json"), scorer);
const { candidate } = call(
  cli,
  "generate",
  app,
  "src/lib/utils-common/string.ts",
  bundle,
  "escapeHtml",
  "escapeRegExp",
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
const checkPatch = (name) =>
  execFileSync("git", ["apply", "--check", join(bundle, name + ".patch")], {
    cwd: app,
  });
checkPatch("apply");
call(cli, "apply", app, bundle, candidate, checked.verified);
try {
  checkPatch("rollback");
  verify(app, out, "generated");
  execFileSync(process.execPath, [join(here, "probe.mjs"), bundle], {
    cwd: app,
    env: envFor("generated", out, join(root, "probe-trace.jsonl")),
    stdio: "inherit",
  });
} catch (error) {
  restore(app, out);
  throw error;
}
console.log(JSON.stringify({ candidate, ...checked }));
