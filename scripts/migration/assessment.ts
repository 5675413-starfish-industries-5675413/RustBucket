import assert from "node:assert/strict";
import {
  readFile,
  realpath,
  stat,
  mkdir,
  writeFile,
  rename,
} from "node:fs/promises";
import { dirname, resolve, relative, isAbsolute, sep, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { builtinModules } from "node:module";
import { version, type ParserOptions } from "prettier";
import { parsers } from "prettier/plugins/typescript";
import {
  object,
  keys,
  strings,
  safePath,
  validateTarget,
  type Target,
} from "./config.js";
import { strictJson } from "./http-config.js";
import { hash } from "./runner.js";
import { runtimeNames, scopeEngine } from "../../distribution/scope.js";
import { canonical } from "../../tests/verification/compare.js";

export interface AssessmentConfig {
  schema: "rustbucket/assessment-config-v1";
  project: string;
  entries: string[];
  sources: string[];
  manifests: string[];
  locks: string[];
  checks: (Target & {
    id: string;
    kind: "build" | "test";
    stage: "original" | "replacement";
  })[];
  timeoutMs: number;
  maxBytes: number;
}
interface Location {
  file: string;
  line: number;
  column: number;
}
export interface Finding extends Location {
  id: string;
  kind: string;
  detail: string;
}
interface Import extends Location {
  syntax: string;
  specifier: string | null;
  typeOnly: boolean;
  resolution: "local" | "builtin" | "external" | "unresolved" | "dynamic";
  target: string | null;
}
export interface Assessment {
  schema: "rustbucket/assessment-v1";
  project: string;
  config: AssessmentConfig;
  engine: Awaited<ReturnType<typeof engine>>;
  inventory: Record<string, string>;
  packages: {
    file: string;
    declarations: Record<string, Record<string, string>>;
    entryMetadata: Record<string, unknown>;
  }[];
  imports: Import[];
  findings: Finding[];
}
export const digest = (x: unknown) => hash(canonical(x));
export async function readJson(path: string, max = 4194304): Promise<unknown> {
  assert.ok((await stat(path)).size <= max, "JSON byte limit");
  return strictJson(await readFile(path, "utf8"));
}
export async function projectFile(project: string, path: string) {
  safePath(path);
  const actual = await realpath(resolve(project, path)),
    rel = relative(project, actual);
  assert.ok(
    rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel),
    "File escapes project",
  );
  assert.ok((await stat(actual)).isFile(), "Regular file required");
  return actual;
}
export async function newOutput(path: string) {
  const dir = resolve(path);
  await mkdir(dirname(dir), { recursive: true });
  await mkdir(dir, { mode: 0o700 });
  return dir;
}
export async function seal(dir: string, report: unknown) {
  await writeFile(
    resolve(dir, "report.tmp"),
    JSON.stringify({ sha256: digest(report), report }, null, 2) + "\n",
    { mode: 0o600 },
  );
  await rename(resolve(dir, "report.tmp"), resolve(dir, "report.json"));
}
export async function unseal(dir: string): Promise<Record<string, unknown>> {
  const e = await readJson(resolve(dir, "report.json"), 16777216);
  object(e);
  keys(e, ["sha256", "report"]);
  object(e.report);
  assert.equal(e.sha256, digest(e.report), "Evidence hash mismatch");
  return e.report;
}
function paths(x: unknown) {
  strings(x);
  assert.ok(x.length <= 500);
  assert.equal(new Set(x).size, x.length);
  for (const p of x) safePath(p);
}
export function validateAssessmentConfig(
  x: unknown,
): asserts x is AssessmentConfig {
  object(x);
  keys(x, [
    "schema",
    "project",
    "entries",
    "sources",
    "manifests",
    "locks",
    "checks",
    "timeoutMs",
    "maxBytes",
  ]);
  assert.equal(x.schema, "rustbucket/assessment-config-v1");
  assert.equal(typeof x.project, "string");
  for (const k of ["entries", "sources", "manifests", "locks"]) paths(x[k]);
  const entries = x.entries as string[],
    sources = x.sources as string[];
  assert.ok(
    entries.length > 0 &&
      entries.every((p) => sources.includes(p) && /\.[cm]?[jt]sx?$/.test(p)),
    "Entry must be declared JS/TS source",
  );
  assert.ok(
    Number.isInteger(x.timeoutMs) &&
      Number(x.timeoutMs) >= 10 &&
      Number(x.timeoutMs) <= 600000,
  );
  assert.ok(
    Number.isInteger(x.maxBytes) &&
      Number(x.maxBytes) >= 1 &&
      Number(x.maxBytes) <= 1048576,
  );
  assert.ok(
    Array.isArray(x.checks) && x.checks.length >= 4 && x.checks.length <= 20,
  );
  const ids = new Set<string>(),
    kinds = new Set<string>();
  for (const c of x.checks) {
    object(c);
    keys(c, ["id", "kind", "stage", "command", "sources"]);
    assert.ok(
      typeof c.id === "string" &&
        /^[a-zA-Z0-9_-]+$/.test(c.id) &&
        !ids.has(c.id),
    );
    ids.add(c.id);
    assert.ok(c.kind === "build" || c.kind === "test");
    assert.ok(c.stage === "original" || c.stage === "replacement");
    kinds.add(c.stage + ":" + c.kind);
    validateTarget({ command: c.command, sources: c.sources });
    paths(c.sources);
  }
  assert.equal(
    kinds.size,
    4,
    "Both original and replacement build/test commands required",
  );
}
export async function engine() {
  const supportSha256: Record<string, string> = {};
  for (const file of [
    "../../distribution/scope.js",
    "config.js",
    "process.js",
    "runner.js",
    "http-config.js",
    "http-process.js",
    "http-runner.js",
    "../../tests/verification/compare.js",
  ])
    supportSha256[file] = hash(await readFile(new URL(file, import.meta.url)));
  return {
    scope: await scopeEngine(),
    parser: "prettier/typescript",
    version,
    node: process.version,
    parserSha256: hash(
      await readFile(
        fileURLToPath(import.meta.resolve("prettier/plugins/typescript")),
      ),
    ),
    analyzerSha256: hash(await readFile(fileURLToPath(import.meta.url))),
    supportSha256,
  };
}
type Ast = Record<string, unknown>;
function node(x: unknown): Ast | null {
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Ast) : null;
}
export function literal(x: unknown): string | null {
  const n = node(x);
  return n?.type === "Literal" && typeof n.value === "string" ? n.value : null;
}
const builtins = new Set(builtinModules.map((s) => s.replace(/^node:/, "")));
const syntaxFile = (p: string) => /\.[cm]?[jt]sx?$/.test(p);
// Share the exact import, scope and host API walk with repository partitioning.
// A caller can spend less than one file's budget but never more.
export async function scanSource(
  file: string,
  source: string,
  addImport: (
    file: string,
    n: Ast,
    syntax: string,
    value: unknown,
    typeOnly?: boolean,
  ) => void,
  finding: (kind: string, detail: string, loc: Location) => void,
  budget = 200000,
) {
  assert.ok(budget <= 200000);
  let visited = 0;
  let ast: unknown;
  // The parser adapter needs filepath, not the printer-only options in the shared type.
  try {
    ast = await parsers.typescript!.parse(source, {
      filepath: file,
    } as ParserOptions);
  } catch (e) {
    throw new Error(
      `Cannot assess ${file}: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const runtime = runtimeNames(ast);
  const stack: unknown[] = [ast];
  while (stack.length) {
    assert.ok(++visited <= budget, "AST node limit");
    const n = node(stack.pop());
    if (!n) continue;
    const t = n.type,
      callee = node(n.callee),
      name = runtime(callee),
      property = node(callee?.property);
    if (
      [
        "ImportDeclaration",
        "ExportNamedDeclaration",
        "ExportAllDeclaration",
      ].includes(String(t)) &&
      n.source
    )
      addImport(
        file,
        n,
        String(t),
        n.source,
        n.importKind === "type" || n.exportKind === "type",
      );
    if (t === "ImportExpression") addImport(file, n, "import()", n.source);
    if (t === "TSImportType") addImport(file, n, "import-type", n.source, true);
    if (t === "TSImportEqualsDeclaration")
      addImport(
        file,
        n,
        "import-equals",
        node(n.moduleReference)?.expression,
        n.importKind === "type",
      );
    if (
      t === "CallExpression" &&
      (name === "require" ||
        (callee?.computed ? literal(property) : property?.name) === "require")
    )
      addImport(file, n, "require()", (n.arguments as unknown[])?.[0]);
    if (t === "NewExpression" && name === "URL")
      addImport(file, n, "asset-url", (n.arguments as unknown[])?.[0]);
    const loc = node(node(n.loc)?.start),
      location = {
        file,
        line: Number(loc?.line ?? 0),
        column: Number(loc?.column ?? 0) + 1,
      };
    if (
      t === "MemberExpression" &&
      [
        "process",
        "globalThis",
        "window",
        "document",
        "navigator",
        "localStorage",
      ].includes(String(runtime(node(n.object))))
    )
      finding(
        "host-api",
        `${String(runtime(node(n.object)))}.${String(node(n.property)?.name ?? literal(n.property) ?? "[computed]")}`,
        location,
      );
    if (
      (t === "CallExpression" || t === "NewExpression") &&
      ["eval", "Function", "Worker", "fetch", "WebSocket"].includes(
        String(name),
      )
    )
      finding("runtime-boundary", String(name), location);
    if (typeof t === "string" && t.startsWith("JSX"))
      finding(
        "ui",
        "JSX requires a separate UI/framework migration decision.",
        { file, line: 0, column: 0 },
      );
    for (const [k, v] of Object.entries(n)) {
      if (["loc", "range", "tokens", "comments", "parent"].includes(k))
        continue;
      if (Array.isArray(v)) stack.push(...v);
      else if (v && typeof v === "object") stack.push(v);
    }
  }

  return visited;
}

export async function analyze(
  config: AssessmentConfig,
  project: string,
): Promise<Assessment> {
  validateAssessmentConfig(config);
  project = await realpath(project);
  const inventory: Record<string, string> = Object.create(null),
    contents = new Map<string, string>();
  const all = [
    ...new Set([
      ...config.sources,
      ...config.manifests,
      ...config.locks,
      ...config.checks
        .filter((c) => c.stage === "original")
        .flatMap((c) => c.sources),
    ]),
  ].sort();
  assert.ok(all.length <= 1000, "Inventory file limit");
  let total = 0;
  for (const p of all) {
    const file = await projectFile(project, p),
      s = await stat(file);
    total += s.size;
    assert.ok(s.size <= 4194304 && total <= 16777216, "Source byte limit");
    const b = await readFile(file);
    assert.equal(b.length, s.size, "Source changed while reading");
    inventory[p] = hash(b);
    contents.set(p, new TextDecoder("utf-8", { fatal: true }).decode(b));
  }
  const r: Assessment = {
    schema: "rustbucket/assessment-v1",
    project,
    config,
    engine: await engine(),
    inventory: Object.fromEntries(Object.entries(inventory)),
    packages: [],
    imports: [],
    findings: [],
  };
  const findingIds = new Set<string>();
  const finding = (
    kind: string,
    detail: string,
    loc: Location = { file: "", line: 0, column: 0 },
  ) => {
    const v = {
        file: loc.file,
        line: loc.line,
        column: loc.column,
        kind,
        detail,
      },
      id = kind + "-" + digest(v).slice(0, 16);
    if (findingIds.has(id)) return;
    findingIds.add(id);
    r.findings.push({ id, ...v });
  };
  finding(
    "coverage",
    "Inventory and entry points are explicitly supplied. Review omitted files, callbacks, object identity, side effects, concurrency, environment and native dependencies; syntax is not whole-program coverage.",
  );
  if (!config.manifests.length)
    finding(
      "manifest-missing",
      "No package manifest supplied; external dependency declarations are unknown.",
    );
  if (!config.locks.length)
    finding(
      "lock-missing",
      "No lockfile supplied; dependency resolution is not frozen by this assessment.",
    );
  for (const file of config.manifests) {
    const m = strictJson(contents.get(file)!);
    object(m);
    const declarations: Record<string, Record<string, string>> = {};
    for (const k of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ]) {
      if (m[k] === undefined) continue;
      object(m[k]);
      assert.ok(
        Object.values(m[k]).every((v) => typeof v === "string"),
        "Dependency declarations must be strings",
      );
      declarations[k] = m[k] as Record<string, string>;
    }
    const entryMetadata: Record<string, unknown> = {};
    for (const k of [
      "name",
      "type",
      "main",
      "module",
      "bin",
      "exports",
      "imports",
      "scripts",
      "workspaces",
    ])
      if (m[k] !== undefined) entryMetadata[k] = m[k];
    r.packages.push({ file, declarations, entryMetadata });
  }
  const addImport = (
    file: string,
    n: Ast,
    syntax: string,
    value: unknown,
    typeOnly = false,
  ) => {
    const loc = node(node(n.loc)?.start),
      line = Number(loc?.line ?? 0),
      column = Number(loc?.column ?? 0) + 1;
    const specifier = literal(value);
    let resolution: Import["resolution"] = "dynamic",
      target: string | null = null;
    if (specifier !== null) {
      if (builtins.has(specifier.replace(/^node:/, ""))) resolution = "builtin";
      else if (specifier.startsWith(".")) {
        const p = posix.normalize(posix.join(posix.dirname(file), specifier));
        const candidates = new Set([
          p,
          ...[
            ".ts",
            ".tsx",
            ".js",
            ".jsx",
            ".mts",
            ".mjs",
            ".cts",
            ".cjs",
            "/index.ts",
            "/index.js",
          ].map((s) => p + s),
        ]);
        if (/\.[cm]?js$/.test(p))
          for (const ext of [".ts", ".tsx", ".mts", ".cts"])
            candidates.add(p.replace(/\.[cm]?js$/, ext));
        const found = config.sources.filter((s) => candidates.has(s));
        if (found.length === 1) {
          resolution = "local";
          target = found[0]!;
        } else resolution = "unresolved";
      } else {
        const name = specifier.startsWith("@")
          ? specifier.split("/").slice(0, 2).join("/")
          : specifier.split("/")[0]!;
        resolution = r.packages.some((p) =>
          Object.values(p.declarations).some((d) => Object.hasOwn(d, name)),
        )
          ? "external"
          : "unresolved";
      }
    }
    const v: Import = {
      file,
      line,
      column,
      syntax,
      specifier,
      typeOnly,
      resolution,
      target,
    };
    r.imports.push(v);
    if (resolution !== "local")
      finding(
        resolution,
        `${syntax}: ${specifier ?? "non-literal module"}${typeOnly ? " (type-only)" : ""}`,
        v,
      );
    if (syntax === "asset-url")
      finding(
        "asset-url",
        "Review URL-created resources/worker entry points; this is a lexical reference, not proof they execute.",
        v,
      );
  };
  let visited = 0;
  for (const file of config.sources.filter(syntaxFile).sort()) {
    visited += await scanSource(
      file,
      contents.get(file)!,
      addImport,
      finding,
      200000 - visited,
    );
  }
  const reached = new Set(config.entries);
  let changed = true;
  while (changed) {
    changed = false;
    for (const i of r.imports)
      if (reached.has(i.file) && i.target && !reached.has(i.target)) {
        reached.add(i.target);
        changed = true;
      }
  }
  for (const p of config.sources.filter(syntaxFile))
    if (!reached.has(p))
      finding(
        "unreached-source",
        "No recognized literal path from declared entries; review worker/plugin/runtime loading or scope.",
        { file: p, line: 0, column: 0 },
      );
  r.imports.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.column - b.column ||
      a.syntax.localeCompare(b.syntax),
  );
  r.findings.sort((a, b) => a.id.localeCompare(b.id));
  assert.ok(
    Buffer.byteLength(JSON.stringify(r)) <= 4194304,
    "Assessment evidence limit",
  );
  for (const [file, expected] of Object.entries(r.inventory))
    assert.equal(
      hash(await readFile(await projectFile(project, file))),
      expected,
      "Source changed during assessment",
    );
  return r;
}
export async function assessProject(path: string, output: string) {
  const c = await readJson(path);
  validateAssessmentConfig(c);
  const r = await analyze(c, resolve(dirname(path), c.project));
  const dir = await newOutput(output);
  await seal(dir, r);
  return r;
}
export async function auditAssessment(dir: string): Promise<Assessment> {
  const r = await unseal(dir);
  assert.equal(r.schema, "rustbucket/assessment-v1");
  validateAssessmentConfig(r.config);
  assert.equal(typeof r.project, "string");
  const actual = await analyze(r.config, r.project as string);
  assert.deepEqual(actual, r, "Assessment source, parser or findings drift");
  return actual;
}
