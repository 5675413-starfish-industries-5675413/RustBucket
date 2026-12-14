// Repository-authored qualification clients. No upstream agent/setup is invoked.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, relative } from "node:path";
import {
  assessProject,
  type AssessmentConfig,
} from "./migration/assessment.js";
import {
  createHandoff,
  decisionTemplate,
  verifyProject,
  migrationStatus,
  auditStatus,
} from "./migration/handoff.js";
import { run } from "./migration/runner.js";
import { runHttp } from "./migration/http-runner.js";
import type { Config } from "./migration/config.js";
import type { HttpConfig } from "./migration/http-config.js";
const project = process.cwd(),
  output = resolve(process.argv[2] ?? "work/migration-assessment-example");
await mkdir(output, { mode: 0o700 });
const rustc = execFileSync(
  "rustup",
  ["which", "--toolchain", "1.100.0", "rustc"],
  { encoding: "utf8" },
).trim();
const cargo = execFileSync(
  "rustup",
  ["which", "--toolchain", "1.100.0", "cargo"],
  { encoding: "utf8" },
).trim();
const env = [
  "env",
  `RUSTC=${rustc}`,
  `RUSTUP_HOME=${process.env.RUSTUP_HOME ?? join(homedir(), ".rustup")}`,
  `CARGO_HOME=${process.env.CARGO_HOME ?? join(homedir(), ".cargo")}`,
];
const checkSources = [
  "scripts/migrate-http.ts",
  "scripts/migration/http-config.ts",
  "scripts/migration/http-process.ts",
  "scripts/migration/http-runner.ts",
  "scripts/migration/config.ts",
  "scripts/migration/process.ts",
  "scripts/migration/runner.ts",
  "tests/verification/compare.ts",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
];
async function files(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(join(project, dir), { withFileTypes: true })) {
    const p = dir + "/" + e.name;
    if (e.isDirectory()) out.push(...(await files(p)));
    else out.push(p);
  }
  return out.sort();
}
const results = [];
for (const boundary of ["command", "http"] as const) {
  const dir = join(output, boundary);
  await mkdir(dir);
  const verificationPath = join(dir, "migration.json"),
    assessmentPath = join(dir, "assessment.json");
  const v = JSON.parse(
    await readFile(
      boundary === "command"
        ? "examples/migration/text-stats/migration.json"
        : "examples/migration/rustbucket/migration.json",
      "utf8",
    ),
  ) as Config | HttpConfig;
  v.project = project;
  const c: AssessmentConfig = {
    schema: "rustbucket/assessment-config-v1",
    project,
    entries: [],
    sources: [],
    manifests: [],
    locks: ["package-lock.json"],
    checks: [],
    timeoutMs: 120000,
    maxBytes: 1048576,
  };
  if (boundary === "command") {
    const original = "examples/migration/text-stats/original.ts",
      candidate = "examples/migration/text-stats/candidate.rs",
      test = "examples/migration/assessment/check-text-stats.mjs",
      binary = join(dir, "text-stats");
    c.entries = [original];
    c.sources = [original];
    c.manifests = ["package.json"];
    c.checks = [
      {
        id: "typescript-build",
        kind: "build",
        stage: "original",
        command: [
          "{node}",
          "{project}/node_modules/typescript/bin/tsc",
          "--ignoreConfig",
          "--noEmit",
          "--target",
          "ES2024",
          "--module",
          "NodeNext",
          "--types",
          "node",
          original,
        ],
        sources: [original, "package.json", "package-lock.json"],
      },
      {
        id: "typescript-test",
        kind: "test",
        stage: "original",
        command: [
          "{node}",
          "{project}/" + test,
          "{node}",
          "{project}/" + original,
        ],
        sources: [test, original],
      },
      {
        id: "rust-build",
        kind: "build",
        stage: "replacement",
        command: [
          rustc,
          "--edition",
          "2024",
          "-D",
          "warnings",
          "-O",
          candidate,
          "-o",
          binary,
        ],
        sources: [candidate, "rust-toolchain.toml"],
      },
      {
        id: "rust-test",
        kind: "test",
        stage: "replacement",
        command: ["{node}", "{project}/" + test, binary],
        sources: [test, candidate],
      },
    ];
    v.candidate.command = [binary];
  } else {
    c.sources = await files("services/typescript/src");
    c.entries = [
      "services/typescript/src/main.ts",
      "services/typescript/src/workers/reader.ts",
      "services/typescript/src/workers/writer.ts",
    ];
    c.manifests = ["services/typescript/package.json"];
    c.checks = [
      {
        id: "typescript-build",
        kind: "build",
        stage: "original",
        command: [
          "{node}",
          "{project}/node_modules/typescript/bin/tsc",
          "-p",
          "services/typescript/tsconfig.json",
        ],
        sources: [
          ...c.sources,
          "services/typescript/tsconfig.json",
          "tsconfig.json",
          "package.json",
          "package-lock.json",
        ],
      },
      {
        id: "typescript-test",
        kind: "test",
        stage: "original",
        command: [
          "{node}",
          "{project}/dist/scripts/migrate-http.js",
          "record",
          verificationPath,
          join(dir, "original-preflight"),
        ],
        sources: checkSources,
      },
      {
        id: "rust-build",
        kind: "build",
        stage: "replacement",
        command: [
          ...env,
          cargo,
          "build",
          "--locked",
          "--release",
          "-p",
          "rustbucket",
        ],
        sources: [
          ...(await files("services/rust/src")),
          "services/rust/Cargo.toml",
          "Cargo.toml",
          "Cargo.lock",
          "rust-toolchain.toml",
        ],
      },
      {
        id: "rust-test",
        kind: "test",
        stage: "replacement",
        command: [
          "{node}",
          "{project}/dist/scripts/migrate-http.js",
          "check",
          verificationPath,
          join(dir, "original-preflight"),
          join(dir, "candidate-preflight"),
        ],
        sources: checkSources,
      },
    ];
  }
  v.original.sources = [
    ...new Set([
      ...v.original.sources,
      ...c.sources,
      ...c.manifests,
      ...c.locks,
      ...c.checks
        .filter((c) => c.stage === "original")
        .flatMap((c) => c.sources),
    ]),
  ].sort();
  await writeFile(verificationPath, JSON.stringify(v, null, 2) + "\n");
  await writeFile(assessmentPath, JSON.stringify(c, null, 2) + "\n");
  const a = await assessProject(assessmentPath, join(dir, "assessment")),
    d = decisionTemplate(a);
  d.boundary = boundary;
  d.verification = relative(project, verificationPath);
  d.rationale =
    boundary === "command"
      ? "Separate text-statistics executable; UTF-8 bytes, output/errors and restart files remain the contract."
      : "Replace the complete log service HTTP boundary; preserve worker/storage semantics and the independent stopped-state SQLite inspector.";
  const reasons: Record<string, string> = {
    dynamic:
      "app.ts constructs worker URLs from the fixed writer/reader role tuple. Both worker files are explicit entry points; preserve dedicated DB execution and run the unchanged worker failure tests.",
    "runtime-boundary":
      "pool.ts creates a Node Worker. The Rust replacement uses dedicated reader/writer threads; retain the shared shutdown, admission and worker-failure tests.",
    coverage:
      "Only the declared command/service boundary is assessed. Existing frozen tests remain; examples here do not establish third-party or whole-application coverage.",
    builtin:
      "Node runtime capability must be reproduced by the replacement; explicit output/persistence scenarios and preserved tests check the selected behavior.",
    external:
      "Fastify and better-sqlite3 are implementation dependencies. Rust uses Axum/rusqlite behind the same HTTP/state contract; native SQLite differences remain disclosed.",
    "host-api":
      "Process configuration, stdio, signals and shutdown are explicit boundary behavior; preserve the original code/tests and existing external failure suite.",
    "asset-url":
      "Worker files are declared explicitly as entry points. Rust uses dedicated DB threads; the shared failure tests remain authoritative.",
    "unreached-source":
      "The explicit inventory includes worker/support code beyond recognized import paths. Preserve it and run the unchanged service tests; static reachability is incomplete.",
  };
  for (const f of d.findings) {
    const finding = a.findings.find((x) => x.id === f.id)!;
    if (finding.kind === "dynamic")
      assert.ok(
        finding.file === "services/typescript/src/app.ts" &&
          finding.detail === "asset-url: non-literal module",
        "New dynamic boundary requires review",
      );
    if (finding.kind === "runtime-boundary")
      assert.ok(
        finding.file === "services/typescript/src/pool.ts" &&
          finding.detail === "Worker",
        "New runtime boundary requires review",
      );
    const reason = reasons[finding.kind];
    assert.ok(
      reason,
      `Example needs a reviewed decision for ${finding.kind}: ${finding.detail}`,
    );
    f.action = "acknowledge";
    f.reason = reason;
  }
  const decisions = join(dir, "decisions.json");
  await writeFile(decisions, JSON.stringify(d, null, 2) + "\n");
  await createHandoff(join(dir, "assessment"), decisions, join(dir, "handoff"));
  await migrationStatus(
    join(dir, "handoff"),
    "-",
    "-",
    "-",
    "-",
    join(dir, "status-pending"),
  );
  assert.equal(
    (
      await verifyProject(
        join(dir, "handoff"),
        "original",
        join(dir, "original-checks"),
      )
    ).status,
    "passed",
    `${boundary} original checks`,
  );
  const baseline =
    boundary === "command"
      ? await run("record", verificationPath, join(dir, "baseline"))
      : await runHttp("record", verificationPath, join(dir, "baseline"));
  assert.equal(baseline.status, "passed");
  assert.equal(
    (
      await verifyProject(
        join(dir, "handoff"),
        "replacement",
        join(dir, "replacement-checks"),
      )
    ).status,
    "passed",
    `${boundary} replacement checks`,
  );
  const candidate =
    boundary === "command"
      ? await run(
          "check",
          verificationPath,
          join(dir, "candidate"),
          join(dir, "baseline"),
        )
      : await runHttp(
          "check",
          verificationPath,
          join(dir, "candidate"),
          join(dir, "baseline"),
        );
  assert.equal(candidate.status, "passed");
  const s = await migrationStatus(
    join(dir, "handoff"),
    join(dir, "original-checks"),
    join(dir, "replacement-checks"),
    join(dir, "baseline"),
    join(dir, "candidate"),
    join(dir, "status-checked"),
  );
  assert.equal(s.status, "checked");
  await auditStatus(join(dir, "status-checked"));
  results.push({
    boundary,
    files: Object.keys(a.inventory).length,
    imports: a.imports.length,
    findings: a.findings.length,
    buildTestCommands: c.checks.length,
    observationsPerTarget: candidate.observations.length,
    status: s.status,
  });
}
await writeFile(
  join(output, "summary.json"),
  JSON.stringify(results, null, 2) + "\n",
);
console.log(JSON.stringify({ assessmentExample: "passed", clients: results }));
