import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export interface Target {
  command: string[];
  sources: string[];
}
export interface Expected {
  code: number;
  stdout: string;
  stderr: string;
  files: Record<string, string>;
}
export interface Step {
  args: string[];
  stdin: string;
  expect: Expected;
}
export interface Scenario {
  id: string;
  covers: string[];
  files: Record<string, string>;
  steps: Step[];
}
export interface Config {
  schema: "rustbucket/migration-cli-v1";
  project: string;
  original: Target;
  candidate: Target;
  obligations: string[];
  timeoutMs: number;
  maxBytes: number;
  scenarios: Scenario[];
}
export function object(x: unknown): asserts x is Record<string, unknown> {
  assert.ok(x && typeof x === "object" && !Array.isArray(x), "Expected object");
}
export function keys(x: Record<string, unknown>, names: string[]) {
  assert.deepEqual(
    Object.keys(x).sort(),
    names.sort(),
    "Missing/unknown configuration field",
  );
}
export function strings(x: unknown): asserts x is string[] {
  assert.ok(
    Array.isArray(x) &&
      x.every((s) => typeof s === "string" && !s.includes("\0")),
  );
}
export function safePath(x: string) {
  assert.ok(
    x.length > 0 &&
      !x.includes("\\") &&
      !x.includes("\0") &&
      !x.startsWith("/") &&
      x.split("/").every((s) => s !== "" && s !== "." && s !== ".."),
    "Unsafe relative path",
  );
}
export function files(x: unknown) {
  object(x);
  assert.ok(Object.keys(x).length <= 1000);
  for (const [p, value] of Object.entries(x)) {
    safePath(p);
    assert.equal(typeof value, "string");
  }
}
export function validateTarget(t: unknown): asserts t is Target {
  object(t);
  keys(t, ["command", "sources"]);
  strings(t.command);
  strings(t.sources);
  assert.ok(
    t.command.length > 0 && t.command[0]!.length > 0 && t.sources.length > 0,
  );
  for (const p of t.sources) safePath(p);
  assert.equal(new Set(t.sources).size, t.sources.length);
}
export function validateConfig(x: unknown): asserts x is Config {
  object(x);
  keys(x, [
    "schema",
    "project",
    "original",
    "candidate",
    "obligations",
    "timeoutMs",
    "maxBytes",
    "scenarios",
  ]);
  assert.equal(x.schema, "rustbucket/migration-cli-v1");
  assert.equal(typeof x.project, "string");
  assert.ok(
    Number.isInteger(x.timeoutMs) &&
      Number(x.timeoutMs) >= 10 &&
      Number(x.timeoutMs) <= 60000,
  );
  assert.ok(
    Number.isInteger(x.maxBytes) &&
      Number(x.maxBytes) >= 1 &&
      Number(x.maxBytes) <= 1048576,
  );
  for (const name of ["original", "candidate"]) {
    validateTarget(x[name]);
  }
  strings(x.obligations);
  assert.ok(x.obligations.length > 0);
  assert.equal(new Set(x.obligations).size, x.obligations.length);
  assert.ok(x.obligations.every((s) => /^[a-zA-Z0-9_-]+$/.test(s)));
  assert.ok(
    Array.isArray(x.scenarios) &&
      x.scenarios.length > 0 &&
      x.scenarios.length <= 100,
  );
  const ids = new Set();
  const covered = new Set();
  for (const scenario of x.scenarios) {
    object(scenario);
    keys(scenario, ["id", "covers", "files", "steps"]);
    assert.ok(
      typeof scenario.id === "string" &&
        /^[a-zA-Z0-9_-]+$/.test(scenario.id) &&
        !ids.has(scenario.id),
    );
    ids.add(scenario.id);
    strings(scenario.covers);
    assert.ok(scenario.covers.length > 0);
    for (const c of scenario.covers) {
      assert.ok(x.obligations.includes(c));
      covered.add(c);
    }
    files(scenario.files);
    assert.ok(
      Array.isArray(scenario.steps) &&
        scenario.steps.length > 0 &&
        scenario.steps.length <= 20,
    );
    for (const step of scenario.steps) {
      object(step);
      keys(step, ["args", "stdin", "expect"]);
      strings(step.args);
      assert.equal(typeof step.stdin, "string");
      object(step.expect);
      keys(step.expect, ["code", "stdout", "stderr", "files"]);
      assert.ok(
        Number.isInteger(step.expect.code) &&
          Number(step.expect.code) >= 0 &&
          Number(step.expect.code) <= 255,
      );
      assert.equal(typeof step.expect.stdout, "string");
      assert.equal(typeof step.expect.stderr, "string");
      files(step.expect.files);
    }
  }
  assert.equal(
    covered.size,
    x.obligations.length,
    "Every declared obligation needs a scenario",
  );
}
export async function loadConfig(path: string) {
  const raw = await readFile(path);
  assert.ok(raw.length <= 4194304, "Config exceeds 4 MiB");
  const config: unknown = JSON.parse(raw.toString());
  validateConfig(config);
  return {
    config,
    project: await realpath(resolve(dirname(path), config.project)),
  };
}
export function contract(config: Config) {
  const { candidate: _candidate, ...rest } = config;
  return rest;
}
