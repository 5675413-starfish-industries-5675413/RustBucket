import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  realpath,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { canonical, difference } from "../../tests/verification/compare.js";
import { hash, provenance, type Provenance } from "./runner.js";
import { execute, type Execution } from "./process.js";
import {
  strictJson,
  validateHttpConfig,
  type HttpConfig,
  type HttpStep,
} from "./http-config.js";
import {
  HttpServer,
  semantic,
  type RawResponse,
  type Exit,
} from "./http-process.js";

interface Observation {
  scenario: string;
  step: number;
  kind: HttpStep["kind"];
  raw: unknown;
}
interface Fingerprints {
  server: Provenance;
  inspector: Provenance;
  prepare: Provenance | null;
}
interface HttpReport {
  schema: "rustbucket/migration-http-evidence-v1";
  mode: "record" | "check";
  status: "running" | "failed" | "passed";
  config: HttpConfig;
  platform: { os: string; arch: string; node: string };
  provenance: Fingerprints | null;
  baseline: { sha256: string; report: HttpReport } | null;
  observations: Observation[];
  logs: {
    stdout: string;
    stderr: string;
    exit: Exit | null;
    error: string | null;
  }[];
  preparations: Execution[];
  problems: string[];
}
const contract = (c: HttpConfig) => {
  const { candidate: _candidate, ...rest } = c;
  return rest;
};
function inspection(raw: unknown) {
  const r = raw as Execution;
  assert.equal(r.code, 0, "Inspector failed");
  assert.equal(r.signal, null);
  assert.equal(r.error, null);
  assert.equal(r.stderr, "", "Inspector emitted stderr");
  assert.equal(Buffer.from(r.stdout, "base64").toString("base64"), r.stdout);
  return strictJson(
    new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.from(r.stdout, "base64"),
    ),
  );
}
function values(step: HttpStep, raw: unknown, c: HttpConfig) {
  switch (step.kind) {
    case "start":
      return {
        expected: c.readiness.probe.expect,
        actual: semantic(raw as RawResponse, c.readiness.probe.expect),
      };
    case "request":
      return {
        expected: step.expect,
        actual: semantic(raw as RawResponse, step.expect),
      };
    case "inspect":
      return { expected: step.expect, actual: inspection(raw) };
    case "stop":
      return { expected: step.expect, actual: raw };
  }
}
function validateProvenance(p: Provenance, sources: string[]) {
  assert.ok(
    p.command.length > 0 && p.command.every((v) => typeof v === "string"),
  );
  assert.match(p.executableSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(p.sources).sort(), [...sources].sort());
  for (const h of Object.values(p.sources)) assert.match(h, /^[a-f0-9]{64}$/);
}
export function assessHttp(r: HttpReport): string[] {
  validateHttpConfig(r.config);
  assert.ok(r.mode === "record" || r.mode === "check");
  assert.ok(r.provenance);
  const target = r.mode === "record" ? r.config.original : r.config.candidate;
  validateProvenance(r.provenance.server, target.sources);
  validateProvenance(r.provenance.inspector, r.config.inspector.sources);
  if (r.config.prepare) {
    assert.ok(r.provenance.prepare);
    validateProvenance(r.provenance.prepare, r.config.prepare.sources);
  } else assert.equal(r.provenance.prepare, null);
  const plan = r.config.scenarios.flatMap((s) =>
    s.steps.map((step, i) => ({ scenario: s.id, index: i, step })),
  );
  const problems: string[] = [];
  if (r.observations.length !== plan.length)
    problems.push("Incomplete HTTP sequence");
  if (r.logs.length !== plan.filter((p) => p.step.kind === "start").length)
    problems.push("Incomplete server diagnostics");
  const stops = r.observations.filter((o) => o.kind === "stop");
  for (const [i, log] of r.logs.entries()) {
    assert.equal(log.error, null, "Server diagnostics contradict pass");
    assert.ok(log.exit, "Missing confirmed process exit");
    assert.deepEqual(
      log.exit,
      stops[i]?.raw,
      "Diagnostic exit contradicts observation",
    );
    for (const b of [log.stdout, log.stderr])
      assert.equal(Buffer.from(b, "base64").toString("base64"), b);
    assert.ok(
      Buffer.byteLength(log.stdout, "base64") +
        Buffer.byteLength(log.stderr, "base64") <=
        r.config.maxBytes,
      "Server output exceeds budget",
    );
  }
  assert.equal(
    r.preparations.length,
    r.config.prepare ? r.config.scenarios.length : 0,
    "Incomplete preparation evidence",
  );
  for (const p of r.preparations)
    assert.deepEqual(p, {
      code: 0,
      signal: null,
      stdout: "",
      stderr: "",
      error: null,
    });
  if (r.mode === "check") {
    assert.ok(r.baseline);
    assert.equal(r.baseline.report.mode, "record");
    assert.equal(r.baseline.report.status, "passed");
    assert.deepEqual(r.baseline.report.problems, []);
    assert.equal(hash(canonical(r.baseline.report)), r.baseline.sha256);
    assert.deepEqual(assessHttp(r.baseline.report), []);
    assert.deepEqual(r.platform, r.baseline.report.platform, "Runtime drift");
    assert.deepEqual(
      r.provenance.inspector,
      r.baseline.report.provenance!.inspector,
      "Inspector drift",
    );
    assert.deepEqual(
      r.provenance.prepare,
      r.baseline.report.provenance!.prepare,
      "Preparation drift",
    );
    assert.deepEqual(
      contract(r.config),
      contract(r.baseline.report.config),
      "Frozen HTTP contract changed",
    );
  } else assert.equal(r.baseline, null);
  for (const [i, o] of r.observations.entries()) {
    const p = plan[i];
    if (
      !p ||
      p.scenario !== o.scenario ||
      p.index !== o.step ||
      p.step.kind !== o.kind
    ) {
      problems.push(`Unexpected observation ${i}`);
      continue;
    }
    const { expected, actual } = values(p.step, o.raw, r.config);
    const d = difference(expected, actual);
    if (d) problems.push(`${o.scenario}:${o.step} oracle ${d.path} ${d.kind}`);
    if (r.baseline) {
      const b = r.baseline.report.observations[i]!;
      if (difference(values(p.step, b.raw, r.config).actual, actual))
        problems.push(`${o.scenario}:${o.step} differs from original`);
    }
  }
  return problems;
}
async function save(dir: string, r: HttpReport) {
  await writeFile(
    join(dir, "report.tmp"),
    JSON.stringify({ sha256: hash(canonical(r)), report: r }, null, 2) + "\n",
    { mode: 0o600 },
  );
  await rename(join(dir, "report.tmp"), join(dir, "report.json"));
}
export async function auditHttp(dir: string) {
  const path = join(dir, "report.json");
  assert.ok((await stat(path)).size <= 67108864, "Evidence exceeds 64 MiB");
  const e = JSON.parse(await readFile(path, "utf8")) as {
    sha256: string;
    report: HttpReport;
  };
  assert.equal(e.report.schema, "rustbucket/migration-http-evidence-v1");
  assert.equal(e.sha256, hash(canonical(e.report)), "Evidence hash mismatch");
  assert.equal(e.report.status, "passed");
  assert.deepEqual(e.report.problems, []);
  assert.deepEqual(assessHttp(e.report), []);
  return e.report;
}
export async function runHttp(
  mode: "record" | "check",
  path: string,
  output: string,
  baselinePath?: string,
) {
  assert.ok((await stat(path)).size <= 4194304, "Config exceeds 4 MiB");
  const config: unknown = strictJson(await readFile(path, "utf8"));
  validateHttpConfig(config);
  const project = await realpath(resolve(dirname(path), config.project)),
    dir = resolve(output);
  await mkdir(dirname(dir), { recursive: true });
  await mkdir(dir, { mode: 0o700 });
  const report: HttpReport = {
    schema: "rustbucket/migration-http-evidence-v1",
    mode,
    status: "running",
    config,
    platform: {
      os: process.platform,
      arch: process.arch,
      node: process.version,
    },
    provenance: null,
    baseline: null,
    observations: [],
    logs: [],
    preparations: [],
    problems: [],
  };
  await save(dir, report);
  const fingerprints = async (original: boolean): Promise<Fingerprints> => ({
    server: await provenance(
      original ? config.original : config.candidate,
      project,
    ),
    inspector: await provenance(config.inspector, project),
    prepare: config.prepare ? await provenance(config.prepare, project) : null,
  });
  let active: HttpServer | undefined;
  let budget = 0;
  const retainLog = (server: HttpServer) => {
    const log = server.diagnostic();
    budget += Buffer.byteLength(JSON.stringify(log));
    assert.ok(budget <= 16777216, "HTTP evidence byte limit");
    report.logs.push(log);
  };
  try {
    const original = await fingerprints(true);
    if (mode === "check") {
      assert.ok(baselinePath);
      const baseline = await auditHttp(baselinePath);
      assert.equal(baseline.mode, "record");
      assert.deepEqual(
        contract(config),
        contract(baseline.config),
        "Frozen HTTP contract changed",
      );
      assert.deepEqual(
        original,
        baseline.provenance,
        "Original or adapter drift",
      );
      assert.deepEqual(
        report.platform,
        baseline.platform,
        "Record and check on the same platform/runtime",
      );
      report.baseline = { sha256: hash(canonical(baseline)), report: baseline };
    }
    report.provenance = await fingerprints(mode === "record");
    const target = mode === "record" ? config.original : config.candidate;
    for (const scenario of config.scenarios) {
      const state = join(dir, "state", scenario.id);
      await mkdir(state, { recursive: true, mode: 0o700 });
      const expand = (s: string) =>
        s
          .replaceAll("{project}", project)
          .replaceAll("{state}", state)
          .replaceAll("{node}", process.execPath);
      const command = (p: Provenance) => p.command.map(expand);
      let initialBytes = 0;
      for (const [p, text] of Object.entries(scenario.files)) {
        initialBytes += Buffer.byteLength(text);
        assert.ok(initialBytes <= config.maxBytes, "Seed file byte limit");
        const dest = join(state, p);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, text, { mode: 0o600 });
      }
      if (report.provenance.prepare) {
        const r = await execute(
          command(report.provenance.prepare),
          state,
          "",
          config.timeoutMs,
          config.maxBytes,
        );
        report.preparations.push(r);
        assert.deepEqual(
          r,
          { code: 0, signal: null, stdout: "", stderr: "", error: null },
          "State preparation failed",
        );
      }
      for (const [i, step] of scenario.steps.entries()) {
        let raw: unknown;
        switch (step.kind) {
          case "start":
            active = new HttpServer(
              command(report.provenance.server),
              target.cwd === "project" ? project : state,
              Object.fromEntries(
                Object.entries(target.env).map(([k, v]) => [k, expand(v)]),
              ),
              config,
              state,
            );
            raw = await active.ready();
            break;
          case "request":
            assert.ok(active);
            raw = await active.send(step);
            break;
          case "stop":
            assert.ok(active);
            raw = await active.stop(step.signal);
            await active.cleanup();
            retainLog(active);
            active = undefined;
            break;
          case "inspect":
            assert.ok(!active);
            raw = await execute(
              command(report.provenance.inspector),
              state,
              "",
              config.timeoutMs,
              config.maxBytes,
            );
            break;
        }
        const observation = {
          scenario: scenario.id,
          step: i,
          kind: step.kind,
          raw,
        };
        budget += Buffer.byteLength(JSON.stringify(observation));
        assert.ok(budget <= 16777216, "HTTP evidence byte limit");
        report.observations.push(observation);
        await save(dir, report);
        if (step.kind === "inspect") inspection(raw);
        if (step.kind === "start")
          assert.deepEqual(
            semantic(raw as RawResponse, config.readiness.probe.expect),
            config.readiness.probe.expect,
            "Readiness probe mismatch",
          );
      }
    }
    assert.deepEqual(
      await fingerprints(mode === "record"),
      report.provenance,
      "Target or adapter changed during execution",
    );
    assert.deepEqual(
      await fingerprints(true),
      original,
      "Original changed during execution",
    );
    report.problems = assessHttp(report);
  } catch (e) {
    report.problems.push(
      (e instanceof Error ? e.message : String(e)).slice(0, 16384),
    );
  } finally {
    if (active) {
      try {
        await active.cleanup();
        retainLog(active);
      } catch (e) {
        report.problems.push(String(e));
      }
    }
  }
  report.status = report.problems.length ? "failed" : "passed";
  await save(dir, report);
  return report;
}
