import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
const [stage, app, project] = process.argv.slice(2);
const active = stage === "adoption",
  here = import.meta.dirname;
const root = resolve(app, ".."),
  path = (name) => join(root, stage + "-" + name);
assert.equal(
  readFileSync(join(root, "rustbucket-disposable"), "utf8"),
  "6d8c856bbb46b089371952981f113c3e318818fd",
);
const hash = (x) => createHash("sha256").update(x).digest("hex");
const source = join(app, "src/lib/utils-common/string.ts");
const original = readFileSync(source, "utf8");
assert.equal(
  hash(original),
  "18f29c756e4ba1fe543f8d5e0ea47df98a8b62a0e7c9f3544f31d6368c9b758f",
  "TypeDoc scorer drift",
);
const tests = () =>
  hash(
    JSON.stringify(
      readdirSync(join(app, "src"), { recursive: true })
        .filter((f) => /\.test\.tsx?$/.test(f))
        .sort()
        .map((f) => [f, hash(readFileSync(join(app, "src", f)))]),
    ),
  );
const files = tests();
assert.equal(
  files,
  "6e06497e0224df1379332a8f0ed406a5eafe9db6b5c2ad3b296c751ef520bf80",
  "TypeDoc test source drift",
);

const tag =
  "for (const name of values) {\n        const distance = editDistance(compareTo, name);";
assert.equal(original.split(tag).length, 2);
// Keep the two source lines so the generated documentation retains source positions.
const overlay = original.replace(
  tag,
  `const score = Reflect.get(globalThis, Symbol.for("rustbucket.typedoc.v1")) as
        ((names: string[], query: string) => number[] | undefined) | undefined;
    const batch = score ? Array.from(values) : undefined;
    const scores = batch && score?.(batch, compareTo);
    let offset = 0;
    for (const name of batch ?? values) {`.replace(/\s+/g, " ") +
    `
        const distance = scores ? scores[offset++]! : editDistance(compareTo, name);`,
);
function run(cmd, args, label, code = 0, enable = active) {
  const trace = path(label + ".jsonl");
  assert.ok(!existsSync(trace), "use a fresh disposable checkout");
  const env = { ...process.env, NODE_OPTIONS: "--no-experimental-strip-types" };
  if (enable)
    Object.assign(env, {
      RB_PROJECT: project,
      RB_TRACE: trace,
      NODE_OPTIONS:
        env.NODE_OPTIONS +
        " --import=" +
        pathToFileURL(join(here, "bridge.mjs")),
    });
  const r = spawnSync(cmd, args, {
    cwd: app,
    env,
    encoding: "utf8",
    maxBuffer: 8388608,
    timeout: 240000,
  });
  if (r.error) throw r.error;
  writeFileSync(path(label + ".log"), r.stdout + r.stderr);
  assert.equal(r.status, code, (r.stderr + r.stdout).slice(-1000));
  const rows = existsSync(trace)
    ? readFileSync(trace, "utf8")
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x))
    : [];
  return { stdout: r.stdout, stderr: r.stderr, rows };
}
try {
  if (active) writeFileSync(source, overlay);
  run("pnpm", ["run", "build"], "build", 0, false);
  const suite = run(
    "pnpm",
    [
      "run",
      "test:full",
      "--reporter",
      "json",
      "--reporter-option",
      "output=" + path("tests.json"),
    ],
    "suite",
  );
  const report = JSON.parse(readFileSync(path("tests.json")));
  const { passes, pending, failures } = report.stats;
  assert.deepEqual([passes, pending, failures], [1059, 4, 0]);
  assert.equal(tests(), files);
  const cli = run(process.execPath, ["bin/typedoc", "--entryPints"], "cli", 1);
  assert.match(cli.stderr, /Unknown option: --entryPints,[\s\S]*entryPoints/);
  if (active)
    assert.ok(
      cli.rows.some(
        (r) => r.owner === "rust" && r.requests === 2 && r.batches === 4,
      ),
      "real CLI missed native branch",
    );
  if (active)
    assert.ok(
      suite.rows.some((r) => r.owner === "rust" && r.batches > 0),
      "no upstream native coverage",
    );
  const doc = path("doc.json");
  run(
    process.execPath,
    [
      "bin/typedoc",
      "--entryPoints",
      "src/lib/utils-common/string.ts",
      "--json",
      doc,
      "--skipErrorChecking",
    ],
    "documentation",
  );
  const written = JSON.parse(readFileSync(doc));
  assert.ok(written.children.some((x) => x.name === "getSimilarValues"));
  const probe = run(
    process.execPath,
    [join(here, "probe.mjs"), stage],
    "probe",
  );
  const { checks, sha256, rollback } = JSON.parse(probe.stdout);
  assert.equal(rollback, active ? "verified" : null);
  const batches = (rows) => rows.reduce((n, r) => n + r.batches, 0);
  console.log(
    JSON.stringify({
      stage,
      passes,
      pending,
      failures,
      files,
      titles: hash(
        JSON.stringify(
          [report.passes, report.pending].map((list) =>
            list.map((x) => x.fullTitle).sort(),
          ),
        ),
      ),
      observations: hash(
        JSON.stringify([sha256, cli.stderr, hash(readFileSync(doc))]),
      ),
      checks,
      rollback,
      nativeCalls:
        batches(probe.rows) + batches(cli.rows) + batches(suite.rows),
      detail: {
        cli: cli.rows,
        suite: suite.rows,
        probe: probe.rows,
        document: hash(readFileSync(doc)),
        cliError: cli.stderr,
      },
    }),
  );
} finally {
  if (active) {
    assert.equal(
      readFileSync(source, "utf8"),
      overlay,
      "unexpected concurrent edit",
    );
    writeFileSync(source, original);
  }
}
