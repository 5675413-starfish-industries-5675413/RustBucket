import assert from "node:assert/strict";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assessProject } from "../../dist/scripts/migration/assessment.js";
import {
  createHandoff,
  decisionTemplate,
  verifyProject,
  migrationStatus,
  auditStatus,
} from "../../dist/scripts/migration/handoff.js";
import { runHttp } from "../../dist/scripts/migration/http-runner.js";
import { contract, exercise } from "../json-server/scenario.mjs";
import { hash } from "./protocol.mjs";

const dir = fileURLToPath(new URL(".", import.meta.url));
const read = (p) => JSON.parse(readFileSync(p));
const write = (p, v) =>
  writeFileSync(p, JSON.stringify(v, null, 2) + "\n", { flag: "wx" });
function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}
export async function qualify(root, source, variant) {
  const rust = variant === "batch";
  const path = (name) => join(root, name);
  const app = path("app"),
    file = (name) => join(app, name);
  mkdirSync(root);
  const { files } = read(join(source, "../upstream.json"));
  const check = () => {
    for (const [name, digest] of Object.entries(files))
      assert.equal(hash(readFileSync(file(name))), digest, name);
  };
  for (const name of Object.keys(files)) copy(join(source, name), file(name));
  check();
  cpSync(join(source, "node_modules"), file("node_modules"), {
    recursive: true,
    verbatimSymlinks: true,
  });
  for (const name of [
    "server.mjs",
    "adapter-test.mjs",
    "inspect.mjs",
    "compare.mjs",
    ...(rust ? ["native/Cargo.lock", "native/Cargo.toml"] : []),
  ]) {
    copy(join(dir, "../json-server", name), file("bridge/" + name));
  }
  // Preserve the entire differential corpus and assertions. The G5 counter
  // measures predicate calls, which now include empty-query JS fast paths.
  const directPath = file("bridge/compare.mjs");
  const comparison = readFileSync(directPath, "utf8");
  assert.ok(comparison.includes("nativeCalls: count()"));
  writeFileSync(
    directPath,
    comparison.replace("nativeCalls: count()", "predicateCalls: count()"),
  );
  for (const name of ["matcher.mjs", "enable.mjs", "edges.mjs"])
    copy(join(dir, "filter", name), file("bridge/" + name));
  if (rust) copy(join(dir, "filter/lib.rs"), file("bridge/native/src/lib.rs"));
  writeFileSync(
    file("bridge/variant.mjs"),
    "export const variant=" + JSON.stringify(variant) + ";\n",
  );
  // Reuse only the audited G5 inventory and commands from the trusted installation.
  const prior = read(join(source, "../assessment/report.json")).report;
  const config = structuredClone(prior.config);
  const base = read(join(source, "migration.json")).original.sources;
  const plan = "bridge/build/plan.js",
    binary = "bridge/matcher.node";
  const extra = [
    "bridge/matcher.mjs",
    "bridge/enable.mjs",
    "bridge/variant.mjs",
    "bridge/plan.ts",
    "bridge/edges.mjs",
    "bridge/compare.mjs",
    ...(rust
      ? [
          "bridge/native/Cargo.toml",
          "bridge/native/Cargo.lock",
          "bridge/native/src/lib.rs",
        ]
      : []),
  ];
  const scenario = contract(base, [
    ...base,
    ...extra,
    plan,
    ...(rust ? [binary] : []),
  ]);
  // The service hook replaces only the collection filter. The G5 server still owns HTTP.
  assert.equal(scenario.candidate.command[4], "native");
  scenario.candidate.command[4] = "typescript";
  write(file("migration.json"), scenario);
  const stage = "replacement";
  const inputs = config.checks.find((x) => x.id === "ts-build").sources;
  const checks = config.checks.filter((c) => c.stage === "original");
  checks.push({
    id: "plan-build",
    kind: "build",
    stage,
    sources: extra,
    command: [
      "{node}",
      "node_modules/typescript/bin/tsc",
      "--target",
      "ES2022",
      "--module",
      "nodenext",
      "--strict",
      "--skipLibCheck",
      "--outDir",
      "bridge/build",
      "bridge/plan.ts",
    ],
  });
  for (const c of config.checks.filter((c) => c.stage === stage)) {
    if (!rust && c.id.startsWith("native-")) continue;
    checks.push({ ...c, sources: [...inputs, ...extra] });
  }
  checks.push({
    id: "edges",
    kind: "test",
    stage,
    sources: [...inputs, ...extra],
    command: ["{node}", "bridge/edges.mjs"],
  });
  config.checks = checks;
  write(file("assessment.json"), config);
  const a = await assessProject(file("assessment.json"), path("assessment"));
  assert.deepEqual(a.findings, prior.findings);
  const decisions = decisionTemplate(a);
  const saved = read(join(source, "../decisions.json"));
  assert.deepEqual(
    saved.findings.map((x) => x.id),
    decisions.findings.map((x) => x.id),
  );
  decisions.findings = saved.findings;
  decisions.boundary = "http";
  decisions.verification = "migration.json";
  decisions.rationale =
    "Only replace the in-memory collection filter with " +
    variant +
    ". Preserve all original HTTP and persistence ownership.";
  write(path("decisions.json"), decisions);
  const handoff = path("handoff");
  await createHandoff(path("assessment"), path("decisions.json"), handoff);
  const verify = async (stage) => {
    const report = await verifyProject(handoff, stage, path(stage));
    assert.equal(report.status, "passed", JSON.stringify(report.problems));
    const output = (id) =>
      Buffer.from(
        report.results.find((r) => r.id === id).execution.stdout,
        "base64",
      ).toString();
    const suite = output(stage + "-suite");
    const nested = output(stage + "-nested");
    for (const [text, n] of [
      [suite, 127],
      [nested, 2],
    ]) {
      assert.match(text, new RegExp("pass " + n + "\\b"));
      for (const key of ["fail", "skipped", "cancelled", "todo"])
        assert.match(text, new RegExp(key + " 0\\b"));
    }
    const identities = [suite, nested]
      .flatMap((s) =>
        s
          .split("\n")
          .filter((l) => l.includes("✔"))
          .map((l) => l.trim().replace(/ \([^()]*ms\)$/, "")),
      )
      .sort();
    assert.ok(identities.length >= 129);
    return { output, suite, identities };
  };
  const baseline = await verify("original");
  const recorded = await runHttp(
    "record",
    file("migration.json"),
    path("baseline"),
  );
  assert.equal(recorded.status, "passed", JSON.stringify(recorded.problems));
  // The pinned upstream tsconfig discovers every .ts file in the project.
  // Introduce this replacement input only after freezing the baseline build.
  copy(join(dir, "filter/plan.ts"), file("bridge/plan.ts"));
  const candidate = await verify(stage);
  assert.deepEqual(candidate.identities, baseline.identities);
  const counts = [...candidate.suite.matchAll(/G6 scans (\d+) batches (\d+)/g)];
  const scans = counts.reduce((n, x) => n + Number(x[1]), 0);
  const batches = counts.reduce((n, x) => n + Number(x[2]), 0);
  assert.ok(scans > 0 && (rust ? batches > 0 : batches === 0));
  const direct = JSON.parse(candidate.output("differential")).checked;
  const edges = JSON.parse(candidate.output("edges"));
  assert.equal(direct, 10206);
  assert.equal(edges.cases, 110);
  const result = await runHttp(
    "check",
    file("migration.json"),
    path("candidate"),
    path("baseline"),
  );
  assert.equal(result.status, "passed", JSON.stringify(result.problems));
  assert.equal(result.observations.length, 14);
  const gate = path("checked");
  const status = await migrationStatus(
    handoff,
    path("original"),
    path("replacement"),
    path("baseline"),
    path("candidate"),
    gate,
  );
  assert.equal(status.status, "checked", JSON.stringify(status.problems));
  const adoption = await exercise(root, gate, file(rust ? binary : plan));
  await auditStatus(gate);
  check();
  const summary = {
    variant,
    originalFiles: Object.keys(files).length,
    tests: 129,
    scans,
    batches,
    direct,
    edges,
    http: result.observations.length,
    adoption,
  };
  write(path("summary.json"), summary);
  console.log(JSON.stringify(summary));
  return app;
}
