import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { hash, sha } from "../../distribution/decision/protocol.mjs";
import { power } from "../../distribution/decision/system.mjs";
import { rows, save, json } from "../implementation/common.mjs";
export const workloads = { clean: 0, sparse: 1, repair: 96, typo: null };
export const arms = ["original", "js", "scalar", "eager", "auto"];
export function fixtures(root) {
  const names = Object.keys(
    createRequire(join(root, "base/package.json"))("./dist/index.js"),
  ).sort();
  assert.equal(names.length, 98);
  const titles = [
    "configuration",
    "usage",
    "examples",
    "parameters",
    "compatibility",
  ].flatMap((section) =>
    names.map((name) => name + " " + section + " and related options"),
  );
  const slugs = titles.map((t) => t.toLowerCase().replaceAll(" ", "-"));
  assert.equal(new Set(slugs).size, 490);
  const files = {};
  for (const [job, count] of Object.entries(workloads)) {
    if (count === null) continue;
    const links = Array.from({ length: 96 }, (_, i) => {
      const slug = slugs[(i * 113) % slugs.length];
      return (
        "[section " +
        i +
        "](./reference.md#" +
        (i < count ? slug.slice(0, -1) : slug) +
        ")"
      );
    });
    files[job + "/reference.md"] =
      ["# Reference", ...links, ...titles.map((t) => "## " + t)].join("\n\n") +
      "\n";
    files[job + "/main.ts"] =
      "/**\n * @document reference.md\n * @module\n */\nexport function load(){return 1}\n";
    files[job + "/tsconfig.json"] = JSON.stringify({
      compilerOptions: { target: "es2024", types: [], module: "nodenext" },
      files: ["main.ts"],
    });
  }
  return files;
}
export function stage(root, folder) {
  mkdirSync(folder);
  const files = fixtures(root);
  for (const [name, text] of Object.entries(files)) {
    const file = join(folder, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { flag: "wx" });
  }
  return hash(files);
}
function render(dir, start, end) {
  const files = {};
  let stamp = null,
    pages = 0,
    tags = 0;
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (f.isDirectory()) continue;
    assert.ok(f.isFile());
    const path = join(f.parentPath, f.name),
      name = path.slice(dir.length + 1);
    const bytes = readFileSync(path);
    if (name.endsWith(".html")) pages++;
    if (name !== "sitemap.xml") files[name] = sha(bytes);
    else
      files[name] = sha(
        bytes.toString().replace(/<lastmod>([^<]+)<\/lastmod>/g, (_, s) => {
          const ms = Date.parse(s);
          assert.equal(new Date(ms).toISOString(), s);
          assert.ok(ms >= start && ms <= end);
          stamp ??= ms;
          assert.equal(stamp, ms);
          tags++;
          return "<lastmod>TIME</lastmod>";
        }),
      );
  }
  assert.equal(pages, 4);
  assert.equal(tags, pages);
  assert.ok(files["documents/reference.html"]);
  return {
    stamp,
    pages,
    files: Object.keys(files).length,
    digest: hash(
      Object.keys(files)
        .sort()
        .map((k) => [k, files[k]]),
    ),
  };
}
export function launch(root, out, folder, slot, i) {
  const { arm, job } = slot,
    cwd = join(root, arm === "original" ? "base" : "app");
  const env = { ...process.env, NODE_OPTIONS: "--no-experimental-strip-types" };
  for (const k of ["NODE_PATH", "NODE_COMPILE_CACHE", "NODE_V8_COVERAGE"])
    delete env[k];
  const trace = join(folder, i + ".trace"),
    dest = join(folder, "render-" + i);
  assert.ok(!existsSync(trace) && !existsSync(dest));
  if (!["original", "rollback"].includes(arm)) {
    const { candidate, verified } = json(join(out, "pins.json"));
    Object.assign(env, {
      RB_GENERATED_TRACE: trace,
      RB_BATCH_MODE: arm,
      RB_CANDIDATE_PIN: candidate,
      RB_VERIFIED_PIN: verified,
      NODE_OPTIONS:
        env.NODE_OPTIONS +
        " --import=" +
        pathToFileURL(join(out, "bundle/route.mjs")),
    });
  }
  const config = join(folder, job, "tsconfig.json");
  const args = [
    "bin/typedoc",
    ...(job === "typo"
      ? ["--entryPints"]
      : [
          "--tsconfig",
          config,
          "--entryPoints",
          join(folder, job, "main.ts"),
          "--out",
          dest,
        ]),
  ];
  const before = power(),
    start = Date.now(),
    clock = process.hrtime.bigint();
  const r = spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 60000,
    maxBuffer: 4194304,
  });
  const ns = Number(process.hrtime.bigint() - clock),
    end = Date.now(),
    after = power();
  if (r.error) throw r.error;
  const normalize = (s) =>
    s
      .replaceAll(dest, "OUTPUT")
      .replaceAll(config, "CONFIG")
      .replace(/^(\[debug\].*?)\d+ms/gm, "$1TIME");
  for (const f of ["stdout", "stderr"])
    writeFileSync(join(folder, i + "." + f), r[f]);
  assert.equal(r.status, job === "typo" ? 1 : 0, r.stderr.slice(0, 300));
  if (job === "typo")
    assert.match(r.stderr, /Unknown option: --entryPints,[\s\S]*entryPoints/);
  else
    assert.equal(
      (r.stderr.match(/anchor does not exist/g) ?? []).length,
      workloads[job],
    );
  return {
    slot,
    start,
    end,
    ns,
    before,
    after,
    status: r.status,
    stdout: sha(normalize(r.stdout)),
    stderr: sha(normalize(r.stderr)),
    trace: rows(trace).map((t) => t.editDistance),
    render: job === "typo" ? null : render(dest, start, end),
  };
}
