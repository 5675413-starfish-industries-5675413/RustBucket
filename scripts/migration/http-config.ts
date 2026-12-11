import assert from "node:assert/strict";
import {
  object,
  keys,
  strings,
  files,
  validateTarget,
  type Target,
} from "./config.js";

export interface ServerTarget extends Target {
  cwd: "project" | "state";
  env: Record<string, string>;
}
export interface ResponseContract {
  status: number;
  headers: Record<string, string | null>;
  body: { json: unknown } | { base64: string };
}
export interface RequestSpec {
  method: string;
  path: string;
  headers: Record<string, string>;
  bodyBase64: string;
  expect: ResponseContract;
}
export type HttpStep =
  | ({ kind: "request" } & RequestSpec)
  | { kind: "start" }
  | {
      kind: "stop";
      signal: "SIGTERM" | "SIGKILL";
      expect: { code: number | null; signal: string | null };
    }
  | { kind: "inspect"; expect: unknown };
export interface HttpConfig {
  schema: "rustbucket/migration-http-v1";
  project: string;
  original: ServerTarget;
  candidate: ServerTarget;
  inspector: Target;
  prepare: Target | null;
  readiness: {
    match: Record<string, unknown>;
    portKey: string;
    probe: RequestSpec;
  };
  timeoutMs: number;
  maxBytes: number;
  obligations: string[];
  scenarios: {
    id: string;
    covers: string[];
    files: Record<string, string>;
    steps: HttpStep[];
  }[];
}
export function bytes(value: unknown): asserts value is string {
  assert.equal(typeof value, "string");
  assert.equal(
    Buffer.from(value as string, "base64").toString("base64"),
    value,
    "Canonical base64 required",
  );
}
function headers(value: unknown, nullable = false) {
  object(value);
  for (const [key, v] of Object.entries(value)) {
    assert.match(
      key,
      /^[a-z0-9!#$%&'*+.^_`|~-]+$/,
      "Header names must be lowercase tokens",
    );
    assert.ok(
      (nullable && v === null) ||
        (typeof v === "string" && !/[\r\n\0]/.test(v)),
      "Invalid header value",
    );
  }
}
function response(x: unknown) {
  object(x);
  keys(x, ["status", "headers", "body"]);
  assert.ok(
    Number.isInteger(x.status) &&
      Number(x.status) >= 100 &&
      Number(x.status) <= 599,
  );
  headers(x.headers, true);
  object(x.body);
  assert.equal(Object.keys(x.body).length, 1);
  if (Object.hasOwn(x.body, "base64")) bytes(x.body.base64);
  else {
    assert.ok(Object.hasOwn(x.body, "json"));
    strictJson(JSON.stringify(x.body.json));
  }
}
function request(x: Record<string, unknown>) {
  assert.ok(typeof x.method === "string" && /^[A-Z]+$/.test(x.method));
  assert.ok(
    typeof x.path === "string" &&
      x.path.startsWith("/") &&
      !x.path.startsWith("//") &&
      !/[\s\0#]/.test(x.path),
    "Only origin-form request paths are supported",
  );
  headers(x.headers);
  bytes(x.bodyBase64);
  response(x.expect);
}
// Reject ambiguous object keys and unsafe integer coercion instead of silently
// accepting JSON.parse's last-key-wins/rounded-number behavior. Byte mode remains exact.
export function strictJson(text: string): unknown {
  const parsed: unknown = JSON.parse(text);
  const tokens = text.match(/"(?:\\[\s\S]|[^"\\])*"|[{}[\]:,]/g) ?? [];
  const stack: (Set<string> | null)[] = [];
  for (const [i, token] of tokens.entries()) {
    if (token === "{") stack.push(new Set());
    else if (token === "[") stack.push(null);
    else if (token === "}" || token === "]") stack.pop();
    else if (token.startsWith('"') && tokens[i + 1] === ":") {
      const names = stack.at(-1);
      assert.ok(names);
      const key = JSON.parse(token) as string;
      assert.ok(!names.has(key), "Duplicate JSON key");
      names.add(key);
    }
  }
  const check = (v: unknown): void => {
    if (typeof v === "number")
      assert.ok(
        Number.isFinite(v) &&
          !Object.is(v, -0) &&
          (!Number.isInteger(v) || Number.isSafeInteger(v)),
        "Unsafe JSON number; use byte comparison",
      );
    else if (v && typeof v === "object")
      for (const child of Object.values(v)) check(child);
  };
  check(parsed);
  return parsed;
}
export function validateHttpConfig(x: unknown): asserts x is HttpConfig {
  object(x);
  keys(x, [
    "schema",
    "project",
    "original",
    "candidate",
    "inspector",
    "prepare",
    "readiness",
    "timeoutMs",
    "maxBytes",
    "obligations",
    "scenarios",
  ]);
  assert.equal(x.schema, "rustbucket/migration-http-v1");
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
    const t: unknown = x[name];
    object(t);
    keys(t, ["command", "sources", "cwd", "env"]);
    assert.ok(
      t.cwd === "project" || t.cwd === "state",
      "Explicit server cwd required",
    );
    validateTarget({ command: t.command, sources: t.sources });
    object(t.env);
    for (const [key, v] of Object.entries(t.env)) {
      assert.match(key, /^[A-Za-z_][A-Za-z0-9_]*$/);
      assert.ok(typeof v === "string" && !v.includes("\0"));
    }
  }
  validateTarget(x.inspector);
  if (x.prepare !== null) validateTarget(x.prepare);
  object(x.readiness);
  keys(x.readiness, ["match", "portKey", "probe"]);
  object(x.readiness.match);
  assert.ok(Object.keys(x.readiness.match).length > 0);
  assert.ok(
    typeof x.readiness.portKey === "string" && x.readiness.portKey.length > 0,
  );
  object(x.readiness.probe);
  keys(x.readiness.probe, [
    "method",
    "path",
    "headers",
    "bodyBase64",
    "expect",
  ]);
  request(x.readiness.probe);
  strings(x.obligations);
  assert.ok(
    x.obligations.length > 0 &&
      new Set(x.obligations).size === x.obligations.length,
  );
  assert.ok(x.obligations.every((s) => /^[a-zA-Z0-9_-]+$/.test(s)));
  assert.ok(
    Array.isArray(x.scenarios) &&
      x.scenarios.length > 0 &&
      x.scenarios.length <= 100,
  );
  const ids = new Set(),
    covered = new Set();
  for (const s of x.scenarios) {
    object(s);
    keys(s, ["id", "covers", "files", "steps"]);
    assert.ok(
      typeof s.id === "string" &&
        /^[a-zA-Z0-9_-]+$/.test(s.id) &&
        !ids.has(s.id),
    );
    ids.add(s.id);
    files(s.files);
    strings(s.covers);
    assert.ok(s.covers.length > 0);
    for (const c of s.covers) {
      assert.ok(x.obligations.includes(c));
      covered.add(c);
    }
    assert.ok(
      Array.isArray(s.steps) && s.steps.length > 0 && s.steps.length <= 100,
    );
    let running = false,
      inspected = false;
    for (const step of s.steps) {
      object(step);
      switch (step.kind) {
        case "start":
          keys(step, ["kind"]);
          assert.ok(!running, "Already started");
          running = true;
          break;
        case "request":
          keys(step, [
            "kind",
            "method",
            "path",
            "headers",
            "bodyBase64",
            "expect",
          ]);
          assert.ok(running, "Request requires running server");
          request(step);
          break;
        case "stop":
          keys(step, ["kind", "signal", "expect"]);
          assert.ok(running);
          assert.ok(step.signal === "SIGTERM" || step.signal === "SIGKILL");
          object(step.expect);
          keys(step.expect, ["code", "signal"]);
          assert.ok(
            step.expect.code === null ||
              (Number.isInteger(step.expect.code) &&
                Number(step.expect.code) >= 0 &&
                Number(step.expect.code) <= 255),
          );
          assert.ok(
            step.expect.signal === null ||
              typeof step.expect.signal === "string",
          );
          running = false;
          break;
        case "inspect":
          keys(step, ["kind", "expect"]);
          assert.ok(!running, "Inspection requires stopped server");
          strictJson(JSON.stringify(step.expect));
          inspected = true;
          break;
        default:
          throw new Error("Unknown HTTP step");
      }
    }
    assert.ok(
      !running && inspected && s.steps.at(-1)!.kind === "inspect",
      "Every scenario must finish stopped with independent inspection",
    );
  }
  assert.equal(covered.size, x.obligations.length, "Uncovered obligation");
}
