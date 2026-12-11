import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  access,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { constants } from "node:fs";
import {
  delimiter,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { isDeepStrictEqual } from "node:util";
import { canonical, difference } from "../../tests/verification/compare.js";
import {
  contract,
  loadConfig,
  validateConfig,
  type Config,
  type Expected,
  type Target,
} from "./config.js";
import { execute, type Execution } from "./process.js";

export const hash = (x: string | Buffer) =>
  createHash("sha256").update(x).digest("hex");
interface Observation extends Execution {
  scenario: string;
  step: number;
  files: Record<string, string>;
}
export interface Provenance {
  command: string[];
  executableSha256: string;
  sources: Record<string, string>;
}
interface Report {
  schema: "rustbucket/migration-evidence-v1";
  mode: "record" | "check";
  status: "running" | "passed" | "failed";
  config: Config;
  platform: { platform: string; arch: string; node: string };
  provenance: Provenance | null;
  baseline: { sha256: string; report: Report } | null;
  observations: Observation[];
  problems: string[];
}
function expected(e: Expected) {
  return {
    code: e.code,
    signal: null,
    error: null,
    stdout: Buffer.from(e.stdout).toString("base64"),
    stderr: Buffer.from(e.stderr).toString("base64"),
    files: Object.fromEntries(
      Object.entries(e.files).map(([k, v]) => [
        k,
        Buffer.from(v).toString("base64"),
      ]),
    ),
  };
}
function result(o: Observation) {
  const { scenario: _scenario, step: _step, ...rest } = o;
  return rest;
}
export function assess(report: Report): string[] {
  validateConfig(report.config);
  assert.ok(report.mode === "record" || report.mode === "check");
  assert.ok(
    Array.isArray(report.observations) && Array.isArray(report.problems),
  );
  const problems: string[] = [];
  const plan = report.config.scenarios.flatMap((s) =>
    s.steps.map((step, i) => ({
      scenario: s.id,
      step: i,
      expect: step.expect,
    })),
  );
  if (plan.length !== report.observations.length)
    problems.push("Incomplete observation sequence");
  report.observations.forEach((o, i) => {
    const p = plan[i];
    if (!p || p.scenario !== o.scenario || p.step !== o.step)
      problems.push(`Unexpected observation ${i}`);
    else {
      const d = difference(expected(p.expect), result(o));
      if (d)
        problems.push(`${o.scenario}:${o.step} oracle ${d.path} ${d.kind}`);
    }
  });
  if (!report.provenance) problems.push("Missing provenance");
  else {
    assert.ok(
      Array.isArray(report.provenance.command) &&
        report.provenance.command.length > 0 &&
        report.provenance.command.every((s) => typeof s === "string"),
    );
    assert.match(report.provenance.executableSha256, /^[a-f0-9]{64}$/);
    const target =
      report.mode === "record"
        ? report.config.original
        : report.config.candidate;
    assert.deepEqual(
      Object.keys(report.provenance.sources).sort(),
      [...target.sources].sort(),
    );
    for (const h of Object.values(report.provenance.sources))
      assert.match(h, /^[a-f0-9]{64}$/);
  }
  if (report.mode === "check") {
    assert.ok(report.baseline, "Missing baseline");
    assert.equal(report.baseline.report.mode, "record");
    assert.equal(report.baseline.report.baseline, null);
    assert.equal(
      hash(canonical(report.baseline.report)),
      report.baseline.sha256,
    );
    assert.equal(report.baseline.report.status, "passed");
    assert.deepEqual(report.baseline.report.problems, []);
    assert.deepEqual(assess(report.baseline.report), []);
    assert.deepEqual(
      contract(report.config),
      contract(report.baseline.report.config),
      "Frozen contract changed",
    );
    report.observations.forEach((o, i) => {
      const b = report.baseline!.report.observations[i];
      if (!b || !isDeepStrictEqual(o, b))
        problems.push(`${o.scenario}:${o.step} differs from original`);
    });
  } else assert.equal(report.baseline, null);
  return problems;
}
async function save(directory: string, report: Report) {
  const envelope = { sha256: hash(canonical(report)), report };
  await writeFile(
    join(directory, "report.tmp"),
    JSON.stringify(envelope, null, 2) + "\n",
    { mode: 0o600 },
  );
  await rename(join(directory, "report.tmp"), join(directory, "report.json"));
}
export async function audit(directory: string): Promise<Report> {
  const file = join(directory, "report.json");
  assert.ok((await stat(file)).size <= 67108864, "Evidence exceeds 64 MiB");
  const envelope = JSON.parse(await readFile(file, "utf8")) as {
    sha256: string;
    report: Report;
  };
  assert.equal(envelope.report.schema, "rustbucket/migration-evidence-v1");
  assert.equal(
    envelope.sha256,
    hash(canonical(envelope.report)),
    "Evidence hash mismatch",
  );
  assert.equal(envelope.report.status, "passed", "Run did not pass");
  assert.deepEqual(envelope.report.problems, []);
  assert.deepEqual(assess(envelope.report), []);
  return envelope.report;
}
async function fileHash(path: string) {
  return hash(await readFile(path));
}
function within(root: string, path: string) {
  const r = relative(root, path);
  return r !== ".." && !r.startsWith(".." + sep) && !isAbsolute(r);
}
export async function provenance(
  target: Target,
  project: string,
): Promise<Provenance> {
  const command = target.command.map((v) =>
    v.replaceAll("{project}", project).replaceAll("{node}", process.execPath),
  );
  let executable: string | undefined;
  if (command[0]!.includes("/") && !isAbsolute(command[0]!))
    throw new Error("Executable paths must be absolute or use {project}");
  for (const p of isAbsolute(command[0]!)
    ? [command[0]!]
    : (process.env.PATH ?? "")
        .split(delimiter)
        .filter(isAbsolute)
        .map((p) => join(p, command[0]!))) {
    try {
      await access(p, constants.X_OK);
      executable = await realpath(p);
      break;
    } catch {
      /* Try next PATH entry. */
    }
  }
  assert.ok(executable, "Executable not found");
  command[0] = executable;
  const sources: Record<string, string> = Object.create(null);
  for (const p of target.sources) {
    const path = await realpath(resolve(project, p));
    assert.ok(within(project, path), "Source escapes project");
    assert.ok((await stat(path)).isFile());
    sources[p] = await fileHash(path);
  }
  return {
    command,
    executableSha256: await fileHash(executable),
    sources: Object.fromEntries(Object.entries(sources)),
  };
}
async function snapshot(directory: string, maxBytes: number) {
  const files: Record<string, string> = Object.create(null);
  let bytes = 0,
    count = 0;
  async function walk(dir: string) {
    for (const name of (await readdir(dir)).sort()) {
      assert.ok(++count <= 1000, "File count limit");
      const path = join(dir, name),
        s = await lstat(path);
      assert.ok(!s.isSymbolicLink(), "Symlink output is unsupported");
      if (s.isDirectory()) await walk(path);
      else {
        assert.ok(s.isFile(), "Non-regular output file");
        bytes += s.size;
        assert.ok(bytes <= maxBytes, "File byte limit");
        const data = await readFile(path);
        assert.equal(data.length, s.size, "File changed during snapshot");
        files[relative(directory, path).split(sep).join("/")] =
          data.toString("base64");
      }
    }
  }
  await walk(directory);
  return Object.fromEntries(Object.entries(files));
}
export async function run(
  mode: "record" | "check",
  configPath: string,
  output: string,
  baselinePath?: string,
) {
  const { config, project } = await loadConfig(configPath);
  const directory = resolve(output);
  await mkdir(dirname(directory), { recursive: true });
  await mkdir(directory, { mode: 0o700 });
  const report: Report = {
    schema: "rustbucket/migration-evidence-v1",
    mode,
    status: "running",
    config,
    platform: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
    },
    provenance: null,
    baseline: null,
    observations: [],
    problems: [],
  };
  await save(directory, report);
  try {
    const original = await provenance(config.original, project);
    if (mode === "check") {
      assert.ok(baselinePath, "check requires a baseline directory");
      const baseline = await audit(baselinePath);
      assert.equal(baseline.mode, "record");
      assert.deepEqual(
        contract(config),
        contract(baseline.config),
        "Frozen contract changed",
      );
      assert.deepEqual(
        original,
        baseline.provenance,
        "Original source/command drift: record a new baseline explicitly",
      );
      report.baseline = { sha256: hash(canonical(baseline)), report: baseline };
    }
    const target = mode === "record" ? config.original : config.candidate;
    report.provenance = await provenance(target, project);
    let evidenceBytes = 0;
    for (const scenario of config.scenarios) {
      const cwd = join(directory, "cases", scenario.id);
      await mkdir(cwd, { recursive: true, mode: 0o700 });
      for (const [path, text] of Object.entries(scenario.files)) {
        assert.ok(
          Buffer.byteLength(text) <= config.maxBytes,
          "Input file byte limit",
        );
        const dest = join(cwd, path);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, text, { mode: 0o600 });
      }
      await snapshot(cwd, config.maxBytes);
      for (const [i, step] of scenario.steps.entries()) {
        assert.ok(
          Buffer.byteLength(step.stdin) <= config.maxBytes,
          "stdin byte limit",
        );
        const actual = await execute(
          [...report.provenance.command, ...step.args],
          cwd,
          step.stdin,
          config.timeoutMs,
          config.maxBytes,
        );
        const observation = {
          ...actual,
          scenario: scenario.id,
          step: i,
          files: await snapshot(cwd, config.maxBytes),
        };
        evidenceBytes += Buffer.byteLength(JSON.stringify(observation));
        assert.ok(
          evidenceBytes <= 16777216,
          "Observation evidence exceeds 16 MiB",
        );
        report.observations.push(observation);
        await save(directory, report);
        if (actual.error || actual.signal)
          throw new Error(
            `Execution failed: ${scenario.id}:${i}: ${actual.error ?? actual.signal}`,
          );
      }
    }
    assert.deepEqual(
      await provenance(target, project),
      report.provenance,
      "Target changed during execution",
    );
    assert.deepEqual(
      await provenance(config.original, project),
      original,
      "Original changed during execution",
    );
    report.problems = assess(report);
  } catch (e) {
    report.problems.push(
      (e instanceof Error ? e.message : String(e)).slice(0, 16384),
    );
  }
  report.status = report.problems.length === 0 ? "passed" : "failed";
  await save(directory, report);
  return report;
}
