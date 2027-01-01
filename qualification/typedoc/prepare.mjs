import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
const app = resolve(process.argv[2]),
  out = resolve(process.argv[3]);
const load = createRequire(join(app, "package.json"));
const api = load("./dist/index.js");
const { transformSync } = load("esbuild");
const save = (name, data) =>
  writeFileSync(
    join(out, name),
    typeof data === "string" ? data : JSON.stringify(data) + "\n",
    { flag: "wx" },
  );
mkdirSync(out);
for (const name of ["string", "map"]) {
  const source = readFileSync(
    join(app, "src/lib/utils-common", name + ".ts"),
    "utf8",
  );
  save(
    name + ".js",
    transformSync(source, { loader: "ts", target: "es2024" }).code,
  );
}
for (const name of ["workload.mjs", "batch.mjs", "helpers.mjs"])
  copyFileSync(join(import.meta.dirname, name), join(out, name));
save("package.json", { type: "module" });
// Separate full-matrix oracle, including the original case penalty.
function fixture(query, values) {
  const scores = values.map((name) => {
    const matrix = Array.from({ length: query.length + 1 }, (_, i) =>
      Array.from({ length: name.length + 1 }, (_, j) => i + j),
    );
    for (let i = 1; i <= query.length; i++)
      for (let j = 1; j <= name.length; j++) {
        const a = query[i - 1],
          b = name[j - 1];
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] +
            (a === b ? 0 : a.toUpperCase() === b.toUpperCase() ? 1 : 3),
        );
      }
    return matrix.at(-1).at(-1);
  });
  return { input: { query, values }, expected: { scores } };
}
const workloads = [
  [
    "options",
    "entryPints",
    new api.Options().getDeclarations().map((o) => o.name),
  ],
  ["exports", "DeclaratonReflection", Object.keys(api)],
].map(([id, q, v]) => ({
  id,
  items: v.length,
  repeats: 32,
  primary: true,
  ...fixture(q, v),
}));
assert.deepEqual(
  workloads.map((w) => w.items),
  [111, 98],
);
save("fixtures.json", {
  activation: [
    fixture("", []),
    fixture("A", ["", "a", "B", "A", "A"]),
    fixture("a".repeat(256), ["b".repeat(256)]),
  ],
  workloads,
});
const expected =
  120 *
  (workloads.flatMap((w) => w.expected.scores).reduce((a, b) => a + b, 0) +
    5 *
      ('@example <Options> & "TypeDoc"\n'.repeat(400).trimEnd().length +
        "    @example &lt;Options&gt; &amp; &quot;TypeDoc&quot;\n".repeat(400)
          .length));
save("blind.json", {
  schema: "rustbucket/profile-v1",
  entry: "workload.mjs",
  targets: [],
  timeoutMs: 30000,
  expected,
});
