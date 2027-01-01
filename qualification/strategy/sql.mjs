import assert from "node:assert/strict";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { parsers } from "prettier/plugins/typescript";
import { hash, sha } from "../../distribution/decision/protocol.mjs";
const json = (f) => JSON.parse(readFileSync(f));
export async function configure(root, out) {
  const app = join(root, "sqlapp"),
    base = join(root, "sqlbase");
  function fixture(name, s) {
    const entry = join(out, name + ".sql");
    writeFileSync(entry, s);
    return { entry, digest: sha(s) };
  }
  const feature = readFileSync(
    join(base, "test/features/createTable.ts"),
    "utf8",
  );
  const ddl = [...feature.matchAll(/format\('(CREATE TABLE [^']+;)'\)/g)].map(
    (m) => m[1],
  );
  assert.ok(ddl.length >= 2);
  const perf = readFileSync(join(base, "test/perf/perf-test.js"), "utf8");
  const ast = await parsers.typescript.parse(perf, { filepath: "fixture.ts" });
  function literal(n) {
    if (n.type === "BinaryExpression" && n.operator === "+")
      return literal(n.left) + literal(n.right);
    assert.ok(n.type === "Literal" && typeof n.value === "string");
    return n.value;
  }
  const query = literal(ast.body[0].expression.arguments[0]);
  assert.ok(query.length > 10000);
  return {
    app,
    base,
    file: "src/utils.ts",
    module: "dist/cjs/utils.js",
    exports: ["equalizeWhitespace", "isMultiline"],
    jobs: [
      {
        id: "mysql",
        horizon: 1000,
        train: fixture("mysql0", ddl.join("\n")),
        validate: fixture("mysql1", query),
      },
    ],
  };
}
export function build({ app, env }) {
  execFileSync(
    join(process.env.SQL_BIN, "pnpm"),
    ["--config.verify-deps-before-run=false", "run", "build"],
    {
      cwd: app,
      env: { ...env, PATH: process.env.SQL_BIN + ":" + env.PATH },
      stdio: ["ignore", 2, 2],
      timeout: 180000,
    },
  );
}
function titles(r) {
  return hash(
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
}
export function verify({ root, out, stage, app, env }) {
  const output = join(out, stage + "-suite.json");
  execFileSync(
    process.execPath,
    [
      "node_modules/jest/bin/jest.js",
      "--runInBand",
      "--json",
      "--outputFile=" + output,
      ...(stage === "patched"
        ? ["--setupFiles=" + join(import.meta.dirname, "../adaptive/jest.cjs")]
        : []),
    ],
    {
      cwd: app,
      env: { ...env, RB_SQL_BUNDLE: join(out, "bundle") },
      stdio: ["ignore", 2, 2],
      timeout: 180000,
    },
  );
  const r = json(output);
  assert.equal(titles(r), titles(json(join(root, "sqlbase.json"))));
  assert.ok(
    r.success && r.numPassedTests === 5922 && r.snapshot.matched === 63,
  );
  return {
    passed: r.numPassedTests,
    failed: r.numFailedTests,
    titles: titles(r),
    pending: r.numPendingTests,
    snapshots: r.snapshot.matched,
    files: hash(
      readdirSync(join(app, "test"), { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => [
          join(f.parentPath, f.name).slice(app.length),
          sha(readFileSync(join(f.parentPath, f.name))),
        ])
        .sort(),
    ),
  };
}
export function command({ fixture, dest }) {
  return [
    "bin/sql-formatter-cli.cjs",
    fixture.entry,
    "--language",
    "mysql",
    "--output",
    dest,
  ];
}
export function inspect({ dest, stdout, stderr }) {
  assert.equal(stdout + stderr, "");
  const data = readFileSync(dest);
  assert.ok(data.length > 0);
  return {
    persisted: sha(data),
    files: 1,
    diagnostics: hash([stdout, stderr]),
  };
}
