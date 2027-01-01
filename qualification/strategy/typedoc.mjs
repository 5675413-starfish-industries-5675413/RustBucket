import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { hash, sha } from "../../distribution/decision/protocol.mjs";
import { tests, json } from "../implementation/common.mjs";
export function configure(root, out) {
  const app = join(root, "app"),
    base = join(root, "base");
  const names = [
    ...new Set(
      json(join(root, "distance-apply-tests.json"))
        .passes.map((x) =>
          x.fullTitle
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .trim()
            .slice(0, 94)
            .trim(),
        )
        .filter((s) => s.length >= 26),
    ),
  ];
  assert.ok(names.length >= 600);
  function fixture(id, i) {
    const dir = join(out, id + i);
    mkdirSync(dir);
    const files = {};
    const add = (name, s) => {
      writeFileSync(join(dir, name), s);
      files[name] = sha(s);
    };
    let entry;
    if (id === "includes") {
      entry = i ? "includeTagMultipleRegions.ts" : "includeTagDedent.ts";
      add(
        entry,
        readFileSync(
          join(base, "src/test/converter2/behavior/includeTag", entry),
        ),
      );
    } else {
      entry = "main.ts";
      add(
        entry,
        "/**\n * @document reference.md\n * @module\n */\nexport function load(){return 1}\n",
      );
      const titles = names.slice(i * 300, i * 300 + 300);
      const links = titles
        .slice(0, 40)
        .map(
          (s, j) =>
            "[source " +
            j +
            "](./reference.md#" +
            s.replaceAll(" ", "-") +
            "-missing)",
        );
      add(
        "reference.md",
        ["# Reference", ...links, ...titles.map((t) => "## " + t)].join(
          "\n\n",
        ) + "\n",
      );
    }
    add(
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: {
          target: "es2024",
          module: "nodenext",
          types: ["node"],
          typeRoots: ["../../base/node_modules/@types"],
          skipLibCheck: true,
        },
        files: [entry],
      }),
    );
    return {
      entry: join(dir, entry),
      digest: hash(files),
      missing: id === "includes" ? 0 : 40,
    };
  }
  return {
    app,
    base,
    file: "src/lib/utils-common/string.ts",
    module: "dist/utils-common.js",
    exports: ["dedent", "editDistance"],
    nodeOptions: "--no-experimental-strip-types",
    jobs: ["includes", "repair"].map((id) => ({
      id,
      optimized: id === "repair",
      fixed: id === "repair" ? "auto" : "lazy",
      horizon: 1000,
      train: fixture(id, 0),
      validate: fixture(id, 1),
    })),
  };
}
function run(app, env, args) {
  execFileSync(join(process.env.DOC_BIN, "pnpm"), ["run", ...args], {
    cwd: app,
    env: {
      ...env,
      PATH: process.env.DOC_BIN + ":" + env.PATH,
      NODE_OPTIONS: env.NODE_OPTIONS || "--no-experimental-strip-types",
    },
    stdio: ["ignore", 2, 2],
    timeout: 240000,
  });
}
export function build({ app, env }) {
  run(app, env, ["build"]);
}
export function verify({ root, out, stage, app, env }) {
  const output = join(out, stage + "-suite.json");
  run(app, env, [
    "test:full",
    "--reporter",
    "json",
    "--reporter-option",
    "output=" + output,
  ]);
  const r = json(output),
    baseline = json(join(root, "baseline.json"));
  const titles = hash(
    [r.passes, r.pending].map((list) => list.map((x) => x.fullTitle).sort()),
  );
  assert.equal(titles, baseline.titles);
  assert.equal(r.stats.passes, 1059);
  return {
    titles,
    passed: r.stats.passes,
    pending: r.stats.pending,
    failed: r.stats.failures,
    files: tests(app),
  };
}
export function command({ fixture, dest }) {
  return [
    "bin/typedoc",
    "--tsconfig",
    join(dirname(fixture.entry), "tsconfig.json"),
    "--entryPoints",
    fixture.entry,
    "--out",
    dest,
  ];
}
export function inspect({ fixture, dest, stdout, stderr, start, end }) {
  const paths = readdirSync(dest, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile())
    .map((x) => join(x.parentPath, x.name).slice(dest.length + 1))
    .sort();
  const pages = paths.filter((f) => f.endsWith(".html")).length;
  let tags = 0;
  const files = paths.map((f) => {
    let b = readFileSync(join(dest, f));
    if (f === "sitemap.xml")
      b = b.toString().replace(/<lastmod>([^<]+)<\/lastmod>/g, (_, v) => {
        const t = Date.parse(v);
        assert.ok(start <= t && t <= end);
        tags++;
        return "<lastmod>TIME</lastmod>";
      });
    return [f, sha(b)];
  });
  assert.equal(pages, tags);
  assert.ok(pages >= 3);
  assert.equal(
    (stderr.match(/anchor does not exist/g) ?? []).length,
    fixture.missing,
  );
  const normalize = (s) =>
    s
      .replaceAll(dirname(fixture.entry), "INPUT")
      .replaceAll(dest, "OUTPUT")
      .replace(/^(\[debug\].*?)\d+ms/gm, "$1TIME");
  const logs = [normalize(stdout), normalize(stderr)];
  writeFileSync(dest + ".logs", JSON.stringify(logs));
  return {
    persisted: hash(files),
    files: files.length,
    pages,
    diagnostics: hash(logs),
  };
}
