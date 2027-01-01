import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { cpus, release } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hash, protocol, analyze, fixture, order } from "./protocol.mjs";
const dir = fileURLToPath(new URL(".", import.meta.url));
const read = (p) => JSON.parse(readFileSync(p));
const sha = (p) => hash(readFileSync(p));
const save = (p, v) =>
  writeFileSync(p, JSON.stringify(v, null, 2) + "\n", { flag: "wx" });
const node = (args, cwd) =>
  JSON.parse(
    execFileSync(process.execPath, args, {
      cwd,
      timeout: 60000,
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "production",
        NODE_OPTIONS: "",
        NODE_PATH: "",
      },
    }),
  );
function reference(consumer) {
  const app = join(consumer, "evidence/app");
  const gate = node(
    [
      "node_modules/@rustbucket/migration/dist/scripts/assess-migration.js",
      "audit",
      "evidence/checked",
    ],
    consumer,
  );
  assert.equal(gate.stage, "checked");
  const summary = read(join(app, "../summary.json"));
  assert.equal(summary.revision, "89a34a44b7a6a5311dc84f3b8a1b8b45c0905aea");
  assert.equal(summary.adoption.rollback, "passed");
  assert.equal(summary.addonSha256, sha(join(app, "bridge/matcher.node")));
  assert.equal(
    sha(join(app, "../upstream.json")),
    "b0a7a9727622b287b4afdb7615b5310b1d593993db95ad13d2cd069041bf578b",
  );
  return app;
}
if (process.argv[2] === "audit") {
  const root = resolve(process.argv[3]);
  assert.ok(!existsSync(join(root, "invalid.json")), "Invalid collection");
  const raw = read(join(root, "raw.json"));
  const report = read(join(root, "report.json"));
  assert.equal(report.rawSha256, sha(join(root, "raw.json")));
  assert.deepEqual(report.analysis, analyze(raw));
  for (const [i, round] of raw.rounds.entries())
    for (const run of round)
      assert.deepEqual(read(join(root, i + "-" + run.variant + ".json")), run);
  for (const v of ["planned", "batch"])
    if (raw.variants.includes(v))
      assert.deepEqual(read(join(root, v, "summary.json")), raw.gates[v]);
  console.log(
    JSON.stringify({ status: "audited", decision: report.analysis.decision }),
  );
} else {
  const [, , mode, source, dest] = process.argv;
  assert.equal(process.version, "v26.13.1");
  assert.ok(
    ["profile", "compare"].includes(mode) && source && dest,
    "Supply MIGRATION_CONSUMER and a new output directory",
  );
  const root = resolve(dest);
  mkdirSync(root, { mode: 0o700 });
  try {
    const consumer = realpathSync(source);
    const app = reference(consumer);
    const targets = { original: app, native: app };
    if (mode === "compare") {
      const { qualify } = await import("./qualify.mjs");
      for (const variant of ["planned", "batch"])
        targets[variant] = await qualify(join(root, variant), app, variant);
    }
    const gates = {};
    for (const v of ["planned", "batch"])
      if (targets[v]) {
        gates[v] = read(join(root, v, "summary.json"));
        assert.deepEqual(
          gates[v].adoption,
          read(join(app, "../summary.json")).adoption,
        );
      }
    const files = [
      "lib/service.js",
      "lib/matches-where.js",
      "lib/where-operators.js",
      "bridge/enable.mjs",
      "bridge/matcher.mjs",
    ];
    const variants = Object.keys(targets);
    const snapshot = () =>
      Object.fromEntries(
        variants.map((v) => [
          v,
          Object.fromEntries(
            [
              ...files,
              ...(v === "planned" ? [] : ["bridge/matcher.node"]),
              ...(v === "batch" || v === "planned"
                ? ["bridge/variant.mjs", "bridge/build/plan.js"]
                : []),
            ].map((f) => [f, sha(join(targets[v], f))]),
          ),
        ]),
      );
    const artifacts = snapshot();
    for (const v of variants)
      for (const f of files.filter((f) => f.startsWith("lib/")))
        assert.equal(artifacts[v][f], artifacts.original[f]);
    const raw = {
      protocol,
      fixture,
      variants,
      artifacts,
      gates,
      git: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
      harness: Object.fromEntries(
        [
          "run.mjs",
          "measure.mjs",
          "protocol.mjs",
          ...(mode === "compare"
            ? [
                "qualify.mjs",
                "filter/plan.ts",
                "filter/lib.rs",
                "filter/edges.mjs",
              ]
            : []),
        ].map((f) => [f, sha(join(dir, f))]),
      ),
      start: new Date().toISOString(),
      host: {
        node: process.version,
        os: process.platform,
        release: release(),
        cpu: cpus()[0].model,
        arch: process.arch,
      },
      rounds: [],
    };
    for (let i = 0; i < protocol.rounds; i++) {
      const round = [];
      for (const v of order(variants, i)) {
        const result = node([join(dir, "measure.mjs"), v], targets[v]);
        save(join(root, i + "-" + v + ".json"), result);
        round.push(result);
      }
      raw.rounds.push(round);
    }
    assert.deepEqual(snapshot(), artifacts);
    reference(consumer);
    if (mode === "compare") {
      const { auditStatus } =
        await import("../../dist/scripts/migration/handoff.js");
      for (const v of ["planned", "batch"])
        await auditStatus(join(root, v, "checked"));
    }
    raw.end = new Date().toISOString();
    const path = join(root, "raw.json");
    save(path, raw);
    const report = { rawSha256: sha(path), analysis: analyze(raw) };
    save(join(root, "report.json"), report);
    console.log(
      JSON.stringify({
        root,
        decision: report.analysis.decision,
        sha256: report.rawSha256,
      }),
    );
  } catch (e) {
    save(join(root, "invalid.json"), { reason: e.message });
    throw e;
  }
}
