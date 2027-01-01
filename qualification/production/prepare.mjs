// Disposable checkouts only. Do not use a working application as the base.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { mkdirSync, readFileSync, realpathSync, copyFileSync } from "node:fs";
import { json, save } from "../implementation/common.mjs";
import { sha, hash } from "../../distribution/decision/protocol.mjs";
import workloads from "./workloads.json" with { type: "json" };

const [destination, archives] = process.argv.slice(2);
assert.ok(
  destination && archives && process.argv.length === 4,
  "prepare.mjs NEW_DIR ARCHIVES",
);
process.umask(0o077);
assert.equal(process.version, "v26.13.1");
const sources = Object.entries(workloads).map(([key, w]) => {
  const bytes = readFileSync(resolve(archives, key + ".tgz"));
  assert.equal(sha(bytes), w.archive, key + " archive mismatch");
  return { key, w, bytes };
});
mkdirSync(destination, { mode: 0o700 });
const root = realpathSync(destination);
assert.match(
  root,
  /^[-a-zA-Z0-9_./]{1,48}$/,
  "use a short private path for socket tests",
);
const record = {};
for (const { key, w, bytes } of sources) {
  const doc = key === "typedoc",
    manager = join(root, "pnpm-" + w.pnpm);
  mkdirSync(manager);
  for (const name of ["package.json", "package-lock.json"])
    copyFileSync(
      join(import.meta.dirname, "pnpm-" + w.pnpm, name),
      join(manager, name),
    );
  const env = {
    ...process.env,
    PATH: join(manager, "node_modules/.bin") + ":" + process.env.PATH,
  };
  if (doc) env.NODE_OPTIONS = "--no-experimental-strip-types";
  function run(cwd, cmd, args, extra = {}) {
    return execFileSync(cmd, args, {
      cwd,
      env,
      stdio: ["ignore", 2, 2],
      timeout: 300000,
      ...extra,
    });
  }
  run(manager, "npm", ["ci", "--no-audit", "--ignore-scripts", "--no-fund"]);
  assert.equal(
    run(manager, "pnpm", ["--version"], {
      stdio: "pipe",
      encoding: "utf8",
    }).trim(),
    w.pnpm,
  );
  const base = join(root, doc ? "base" : "sqlbase");
  for (const app of [base, join(root, doc ? "app" : "sqlapp")]) {
    mkdirSync(app);
    run(app, "tar", ["-xzf", "-", "--strip-components=1"], {
      input: bytes,
      stdio: ["pipe", 2, 2],
    });
    run(app, "pnpm", ["install", "--ignore-scripts", "--frozen-lockfile"]);
    run(app, "pnpm", ["run", "build"]);
  }
  if (doc) {
    const out = join(root, "distance-apply-tests.json");
    run(base, "pnpm", [
      "run",
      "test:full",
      "--reporter",
      "json",
      "--reporter-option",
      "output=" + out,
    ]);
    const r = json(out);
    const titles = hash(
      [r.passes, r.pending].map((list) => list.map((t) => t.fullTitle).sort()),
    );
    assert.equal(titles, w.tests.titles);
    assert.equal(r.stats.failures, 0);
    save(join(root, "baseline.json"), { titles });
  } else {
    const out = join(root, "sqlbase.json");
    run(base, process.execPath, [
      "node_modules/jest/bin/jest.js",
      "--runInBand",
      "--json",
      "--outputFile=" + out,
    ]);
    const r = json(out);
    assert.ok(
      r.success &&
        r.numPassedTests === w.tests.passed &&
        r.snapshot.matched === w.tests.snapshots,
    );
    const titles = hash(
      r.testResults
        .flatMap((s) =>
          s.assertionResults.map((t) => [
            s.name.split("/test/").at(-1),
            t.fullName,
            t.status,
          ]),
        )
        .sort(),
    );
    assert.equal(titles, w.tests.titles);
  }
  const adapter = await import("../strategy/" + key + ".mjs");
  const out = join(root, "preview-" + key);
  mkdirSync(out);
  const { jobs } = await adapter.configure(root, out);
  const inputs = Object.fromEntries(
    jobs.map((j) => [
      j.id,
      { train: j.train.digest, validate: j.validate.digest },
    ]),
  );
  assert.deepEqual(inputs, w.inputs, "workload drift");
  record[key] = { ...w, inputs };
}
console.log(
  JSON.stringify({ prepared: save(join(root, "prepared.json"), record) }),
);
