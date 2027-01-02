// Exercise two real Rust addons in one process, first separately then together.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

const dir = resolve(process.argv[2]);
const cli = realpathSync(process.argv[3] ?? "distribution/cli/main.mjs");
mkdirSync(dir, { mode: 0o700 });
const run = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [cli, ...args], {
      cwd: dir,
      timeout: 300000,
      stdio: ["ignore", "pipe", "inherit"],
    }),
  );
const path = (p) => join(dir, p);
const read = (f) => JSON.parse(readFileSync(path(f)));
const hash = (f) =>
  createHash("sha256")
    .update(readFileSync(path(f)))
    .digest("hex");
function put(f, text) {
  writeFileSync(
    path(f),
    typeof text === "string" ? text : JSON.stringify(text),
    { flag: "wx" },
  );
  return hash(f);
}
for (const f of ["app", "app/core", "app/client", "app/tests"])
  mkdirSync(path(f));
put("app/package.json", {
  type: "module",
  scripts: { build: "exit 91", test: "exit 92" },
});
put("app/package-lock.json", {});
const a = "core/left.ts",
  b = "client/right.ts";
put("app/" + a, "export const left = (s: string) => s.trimStart();\n");
put(
  "app/" + b,
  `import {left} from "../core/left.ts";
export const right = (s: string) => s.trimEnd();
export const clean = (s: string) => right(left(s));
`,
);
const probe = `import {clean} from "../client/right.ts";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const output=clean("   two 🌏  ");
assert.equal(output,"two 🌏");
console.log(output);
`;
put("app/tests/check.mjs", probe);
put(
  "app/tests/mismatch.mjs",
  probe +
    `if(readFileSync("client/right.ts","utf8").includes("Symbol.for")) console.log("unexpected");`,
);
put("app/tests/uncovered.mjs", 'console.log("not exercised")');
const scope = run("scope", "app", "scopes");
const plan = run("sequence", "scopes", scope.pin, "plan");
assert.equal(run("sequence", "audit", "plan", plan.pin).status, "audited");
assert.deepEqual(
  read("plan/plan.json")
    .candidates.map((c) => c.wave)
    .sort(),
  [1, 2],
);
const builds = [];
function build(file, name) {
  const directory = "bundle-" + name;
  const { candidate } = run("implement", "batch", "app", file, directory, name);
  const { verified, results } = run(
    "implement",
    "build",
    "app",
    directory,
    candidate,
    file,
  );
  builds.push(results[name].cases);
  return { directory, candidate, verified };
}
const patches = [build(b, "right"), build(a, "left")];
function trial(name, probe, pattern, selected = patches) {
  const bundleFile = name + ".json";
  const pin = put(bundleFile, {
    schema: "rustbucket/rehearsal-v1",
    plan: plan.pin,
    patches: selected,
    probe: "tests/" + probe + ".mjs",
  });
  const args = [
    "sequence",
    "rehearse",
    "plan",
    plan.pin,
    bundleFile,
    pin,
    name,
    "--run-probe",
  ];
  if (pattern) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: "utf8",
      timeout: 120000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, pattern);
  } else assert.ok(run(...args).restored);
  const record = read(name + "/result.json");
  assert.equal(record.status, pattern ? "failed" : "passed");
  assert.equal(record.rollback.verified, true);
  assert.deepEqual(record.rollback.conflicts, []);
  assert.deepEqual(
    record.rollback.restored,
    probe === "uncovered" ? [a] : [b, a],
  );
  assert.deepEqual(
    record.applied.map((p) => p.file),
    name === "partial" ? [a] : record.rollback.restored.toReversed(),
  );
  for (const file of [a, b])
    assert.equal(hash("app/" + file), hash(name + "/app/" + file));
  if (!pattern) {
    assert.deepEqual(
      record.observations.map((x) => x.stage),
      ["original", "wave-1", "wave-2", "restored"],
    );
    assert.equal(new Set(record.observations.map((x) => x.output)).size, 1);
    assert.deepEqual(
      record.observations[2].stats.map((x) => Object.values(x)[0].native),
      [1, 1],
    );
  }
  return {
    status: record.status,
    reason: record.error?.split("\n")[0],
    restored: record.rollback.restored,
    observations: record.observations.length,
  };
}
const good = trial("success", "check");
const mismatch = trial("failed-wave", "mismatch", /Probe output mismatch/);
const uncovered = trial(
  "missed-native",
  "uncovered",
  /Missing native coverage/,
);
// Simulate loss of a second-wave binary after the first wave has passed.
cpSync(path("bundle-right"), path("damaged"), {
  recursive: true,
  filter: (f) => !f.endsWith("/target"),
});
writeFileSync(path("damaged/right/binding/native.node"), "invalid addon");
const partial = trial("partial", "check", /release drift/, [
  { ...patches[0], directory: "damaged" },
  patches[1],
]);
assert.deepEqual(
  read("partial/result.json").observations.map((x) => x.stage),
  ["original", "wave-1", "restored"],
);
console.log(JSON.stringify({ builds, good, mismatch, uncovered, partial }));
