import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
  existsSync,
  symlinkSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { scope, auditScope } from "../../distribution/cli/repository.mjs";
import { partition } from "../../distribution/cli/partition.mjs";
import { inventory } from "../../dist/scripts/migration/discovery.js";
import { auditAssessment } from "../../dist/scripts/migration/assessment.js";

const read = (p) => JSON.parse(readFileSync(p));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "rb-large-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "my app"),
    out = join(root, "scopes");
  function put(name, s) {
    const p = join(app, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, typeof s === "string" ? s : JSON.stringify(s));
    return p;
  }
  put("package.json", { scripts: { build: "exit 54", test: "exit 55" } });
  put("package-lock.json", {});
  const index = () => read(join(out, "scope.json"));
  const analyses = () =>
    index().components.map((c) => read(join(out, c.id, "analysis.json")));
  return { root, app, out, put, index, analyses };
}
test("scope covers an oversized re-export chain once and audits every G3 report", async (t) => {
  const { app, out, put, index, analyses, root } = fixture(t);
  for (let i = 0; i < 505; i++)
    put(
      "src/f" + i + ".ts",
      i
        ? 'export * from "./f' + (i - 1) + '.js"'
        : 'export const clean=(s:string)=>s.trim();throw Error("must not execute")',
    );
  await assert.rejects(inventory(app), /Inventory exceeds/);
  const r = await scope(app, out);
  assert.equal(r.sources, 505);
  assert.equal(r.imports, 504);
  assert.equal(r.components, 2);
  assert.equal(r.assessments, 2);
  assert.equal(r.links, 1);
  const all = analyses().flatMap((a) => a.sources.map((n) => n.file));
  assert.equal(new Set(all).size, 505);
  assert.equal(all.length, 505);
  const [a, b] = index().components;
  assert.deepEqual(a.consumers, [b.id]);
  assert.deepEqual(b.dependencies, [a.id]);
  for (const part of [a, b]) {
    const dir = join(out, part.id);
    const report = await auditAssessment(dir);
    assert.ok(report.config.sources.length <= 500);
    assert.ok(
      read(join(dir, "decisions.template.json")).findings.every(
        (f) => f.action === "block",
      ),
    );
  }
  const checked = JSON.parse(
    execFileSync("python3", [
      "qualification/cli/verify-scope.py",
      app,
      out,
      r.pin,
    ]),
  );
  assert.equal(checked.sources, 505);
  assert.equal(checked.links, 1);
  assert.equal((await auditScope(out, r.pin)).status, "audited");
  assert.equal((await scope(app, join(root, "again"))).pin, r.pin);
});
test("cycle members stay together across directories and a test has a blocked link", async (t) => {
  const { app, out, put, index, analyses } = fixture(t);
  put("src/a/one.ts", 'import "../b/two";');
  put("src/b/two.ts", 'export * from "../a/one.js";');
  put("tests/main.spec.ts", 'import type {X} from "../src/a/one";');
  const r = await scope(app, out);
  assert.equal(r.cycles, 1);
  assert.equal(r.splitCycles, 0);
  assert.equal(r.testPaths, 1);
  assert.deepEqual(index().cycles[0].files, ["src/a/one.ts", "src/b/two.ts"]);
  const target = analyses().find((a) =>
    a.sources.some((n) => n.file.endsWith("one.ts")),
  );
  assert.equal(target.sources.length, 2);
  const link = analyses().flatMap((a) => a.links)[0];
  assert.equal(link.component, target.id);
  assert.equal(link.action, "block");
});
test("a cyclic graph above 500 files splits explicitly and retains both directions", () => {
  const nodes = new Map();
  for (let i = 0; i < 501; i++)
    nodes.set(String(i), {
      owner: null,
      bytes: 5,
      ast: 1,
      imports: [{ target: String((i + 1) % 501) }],
    });
  const { cycles, parts } = partition(nodes, () => ({ bytes: 0 }));
  assert.equal(cycles[0].split, true);
  assert.equal(parts.length, 2);
  for (const part of parts) {
    assert.ok(part.files.length <= 500);
    assert.equal(part.dependencies.length, 1);
  }
});
test("node and byte costs force independent splits including package overhead", () => {
  for (const [bytes, ast, metadata, expected] of [
    [1, 100001, 0, 4],
    [1, 100000, 0, 2],
    [4000000, 1, 1000000, 2],
  ]) {
    const nodes = new Map(
      Array.from({ length: 4 }, (_, i) => [
        String(i),
        { bytes, ast, imports: [], owner: null },
      ]),
    );
    const { parts } = partition(nodes, () => ({ bytes: metadata }));
    assert.equal(parts.length, expected);
    for (const part of parts)
      assert.ok(part.cost.ast <= 200000 && part.cost.bytes <= 16777216);
  }
});
test("workspace exports, conditional package imports and nested owners are visible", async (t) => {
  const { app, out, put, index, analyses } = fixture(t);
  put("package.json", { workspaces: ["packages/*"] });
  put("packages/a/package.json", {
    name: "@org/a",
    imports: { "#util": { src: "./src/util.ts", default: "./dist/util.js" } },
  });
  put("packages/b/package.json", {
    name: "@org/b",
    exports: { "./entry": "./dist/index.js" },
  });
  put("packages/a/src/util.ts", "export {}");
  put("packages/a/src/main.ts", 'import "#util";import "@org/b/entry"');
  put("packages/b/src/index.ts", "export {}");
  const r = await scope(app, out);
  assert.equal(r.assessments, 0);
  const a = analyses()
    .flatMap((x) => x.sources)
    .find((x) => x.file.endsWith("main.ts"));
  assert.equal(a.owner, "packages/a/package.json");
  assert.deepEqual(a.imports.map((e) => e.target).sort(), [
    "packages/a/src/util.ts",
    "packages/b/src/index.ts",
  ]);
  for (const c of index().components) {
    assert.ok(c.problems.length);
    const cfg = read(join(out, c.id, "assessment.json"));
    assert.equal(cfg.manifests.length, 2);
    assert.ok(cfg.checks.every((x) => x.command.length === 0));
    assert.ok(!existsSync(join(out, c.id, "report.json")));
  }
});
test("ambiguous sources, dynamic imports and external references stay blocked", async (t) => {
  const { app, out, put, analyses } = fixture(t);
  put(
    "index.ts",
    'import "./a";import("./missing"); import(what);import "node:fs"; function f(require:any){require("./a")}',
  );
  put("a.ts", "export {}");
  put("a.js", "export {}");
  const r = await scope(app, out);
  assert.equal(r.imports, 4);
  const a = analyses()[0].sources.find((x) => x.file === "index.ts");
  assert.deepEqual(a.imports.map((x) => x.resolution).sort(), [
    "ambiguous",
    "builtin",
    "dynamic",
    "unresolved",
  ]);
  assert.ok(a.findings.every((x) => x.action === "block"));
});
test("missing scripts and declaration-only scopes produce static evidence without invented checks", async (t) => {
  const { app, out, put, index } = fixture(t);
  put("package.json", {});
  put("a.d.ts", "export type A = string;");
  const r = await scope(app, out);
  assert.equal(r.assessments, 0);
  assert.equal(index().components[0].entries, 0);
  assert.equal((await auditScope(out, r.pin)).status, "audited");
});
test("no project execution, symlink traversal, output in project or overwrite", async (t) => {
  const { app, out, put, index, root } = fixture(t);
  put("index.ts", 'throw new Error("no")');
  put("node_modules/pkg/bad.ts", "invalid syntax !");
  put(".hidden/bad.ts", "!");
  symlinkSync(root, join(app, "link"));
  await assert.rejects(scope(app, join(app, "new")), /outside/);
  const r = await scope(app, out);
  assert.equal(r.sources, 1);
  assert.deepEqual(index().skipped, [".hidden", "link", "node_modules"]);
  await assert.rejects(scope(app, out), /EEXIST/);
});
test("scope replay detects wrong pins, changed locks and newly added sources", async (t) => {
  const { app, out, put } = fixture(t);
  put("src/index.ts", "export {}");
  const { pin } = await scope(app, out);
  await assert.rejects(auditScope(out, "a".repeat(64)), /pin mismatch/);
  put("package-lock.json", { v: 1 });
  await assert.rejects(auditScope(out, pin), /changed/);
  put("package-lock.json", {});
  put("extra.ts", "export {}");
  await assert.rejects(auditScope(out, pin), /changed/);
});
test("tampered evidence, injected files and redirected component directories fail replay", async (t) => {
  const { app, out, put, index, root } = fixture(t);
  put("index.ts", "export {}");
  const { pin } = await scope(app, out);
  const part = join(out, index().components[0].id);
  const f = join(part, "decisions.template.json"),
    saved = readFileSync(f);
  writeFileSync(f, "{}");
  await assert.rejects(auditScope(out, pin), /Evidence changed/);
  writeFileSync(f, saved);
  const other = join(part, "extra");
  writeFileSync(other, "");
  await assert.rejects(auditScope(out, pin), /Unexpected evidence/);
  rmSync(other);
  renameSync(part, join(root, "elsewhere"));
  symlinkSync(join(root, "elsewhere"), part);
  await assert.rejects(auditScope(out, pin), /Linked evidence/);
});
test("invalid input aborts the run without a partial assessment", async (t) => {
  const { app, out, put } = fixture(t);
  put("bad.ts", "export const bad = ;");
  await assert.rejects(scope(app, out), /Cannot scope bad.ts/);
  assert.ok(!existsSync(out));
  put("bad.ts", " ".repeat(4 * 1024 * 1024 + 1));
  await assert.rejects(scope(app, out), /bounded regular file/);
  assert.ok(!existsSync(out));
});

test("deep re-export chains partition without recursive graph traversal", () => {
  const nodes = new Map();
  for (let i = 0; i < 12000; i++) {
    const file = "f" + i + ".js";
    nodes.set(file, {
      bytes: 35,
      ast: 5,
      owner: null,
      imports: i === 11999 ? [] : [{ target: "f" + (i + 1) + ".js" }],
    });
  }
  const { parts, cycles } = partition(nodes, () => ({ bytes: 0 }));
  assert.deepEqual(cycles, []);
  assert.equal(parts.length, 24);
  assert.equal(parts[0].dependencies.length, 0);
  for (let i = 1; i < parts.length; i++)
    assert.deepEqual(parts[i].dependencies, [parts[i - 1].id]);
});

test("one component root over the legacy byte limit still covers every input", async (t) => {
  const { app, out, put, index } = fixture(t);
  for (let i = 0; i < 5; i++)
    put("f" + i + ".js", "export {}; /*" + "x".repeat(3500000) + "*/");
  const result = await scope(app, out);
  assert.equal(result.sources, 5);
  assert.equal(result.components, 2);
  assert.equal(result.assessments, 2);
  assert.ok(index().components.every((p) => p.bytes <= 16777216));
});

test("deleting an otherwise valid component report cannot pass the repository audit", async (t) => {
  const { app, out, put, index } = fixture(t);
  put("a.ts", "export const a=1");
  const { pin } = await scope(app, out);
  rmSync(join(out, index().components[0].id, "report.json"));
  await assert.rejects(auditScope(out, pin), /Missing evidence/);
});

test("independent scope verification rejects unlisted directories and linked evidence", async (t) => {
  const { app, out, put, index, root } = fixture(t);
  put("main.ts", "export const x = 1;");
  const { pin } = await scope(app, out);
  const check = () =>
    spawnSync("python3", ["qualification/cli/verify-scope.py", app, out, pin], {
      encoding: "utf8",
    });
  assert.equal(check().status, 0);
  const part = join(out, index().components[0].id);
  for (const dir of [part, out]) {
    const extra = join(dir, "unlisted");
    mkdirSync(extra);
    await assert.rejects(auditScope(out, pin), /Unexpected evidence/);
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unexpected evidence/);
    rmSync(extra, { recursive: true });
  }
  const original = join(root, "original.json");
  const artifact = join(part, "analysis.json");
  renameSync(artifact, original);
  symlinkSync(original, artifact);
  assert.match(check().stderr, /linked evidence/);
});
