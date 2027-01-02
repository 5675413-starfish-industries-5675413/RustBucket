import assert from "node:assert/strict";
import { opendir, realpath } from "node:fs/promises";
import { join, posix } from "node:path";
import { newOutput, projectFile, readJson, seal } from "./assessment.js";
import { object, safePath } from "./config.js";

const omitted = new Set([
  "node_modules",
  "dist",
  "build",
  "target",
  "coverage",
  "out",
  "vendor",
]);
const locks = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
]);
const code = /\.[cm]?[jt]sx?$/;
const declaration = /\.d\.[cm]?ts$/;
interface Hint {
  manifest: string;
  field: string;
  value: string;
  candidates: string[];
}

// This only proposes an inventory. No package script, build command or
// verification decision can be inferred from a manifest.
export async function enumerate(project: string, maxEntries: number) {
  const root = await realpath(project);
  const sources: string[] = [],
    manifests: string[] = [],
    lockfiles: string[] = [],
    skipped: string[] = [];
  const pending = [""];
  let visited = 0;
  while (pending.length) {
    const dir = pending.pop()!;
    for await (const entry of await opendir(join(root, dir))) {
      assert.ok(
        ++visited <= maxEntries,
        "Discovery limit exceeded. Choose a smaller component.",
      );
      const name = entry.name,
        p = posix.join(dir, name);
      if (
        name === "bun.lockb" ||
        entry.isSymbolicLink() ||
        name.startsWith(".") ||
        (entry.isDirectory() && omitted.has(name))
      ) {
        skipped.push(p);
        continue;
      }
      safePath(p);
      if (entry.isDirectory()) pending.push(p);
      else if (entry.isFile()) {
        if (name === "package.json") manifests.push(p);
        else if (locks.has(name)) lockfiles.push(p);
        else if (code.test(name)) sources.push(p);
      }
    }
  }
  for (const list of [sources, manifests, lockfiles, skipped]) list.sort();
  return { root, sources, manifests, lockfiles, skipped };
}

export async function inventory(project: string) {
  const { root, sources, manifests, lockfiles, skipped } = await enumerate(
    project,
    10000,
  );
  assert.ok(
    Math.max(sources.length, manifests.length, lockfiles.length) <= 500 &&
      sources.length + manifests.length + lockfiles.length <= 1000,
    "Inventory exceeds assessment limits. Choose a smaller component.",
  );
  const hints: Hint[] = [];
  const entries = new Set<string>();
  const files = new Set(sources.filter((f) => !declaration.test(f)));
  let nodes = 0;
  for (const manifest of manifests) {
    const pkg = await readJson(await projectFile(root, manifest), 1048576);
    object(pkg);
    const dir = posix.dirname(manifest);
    function visit(field: string, value: unknown, depth = 0) {
      assert.ok(++nodes <= 2000 && depth <= 20, "Package entry metadata limit");
      if (typeof value === "object" && value) {
        for (const [key, item] of Object.entries(value))
          visit(field + "." + key, item, depth + 1);
      } else if (typeof value === "string") {
        const possible = new Set<string>();
        // Never follow a manifest path. Intersect only with enumerated files.
        if (
          !value.startsWith("/") &&
          !value.includes("\\") &&
          !value.split("/").includes("..") &&
          !value.includes("*")
        ) {
          const path = posix.join(dir, value);
          if (files.has(path)) possible.add(path);
          if (!declaration.test(path)) {
            const stem = value.replace(/^\.\//, "").replace(code, "");
            const alternatives = new Set([
              stem,
              stem.replace(/^(dist|build|out|lib)\//, "src/"),
            ]);
            for (const base of alternatives)
              for (const ext of [
                ".ts",
                ".tsx",
                ".mts",
                ".cts",
                ".js",
                ".jsx",
                ".mjs",
                ".cjs",
              ]) {
                const p = posix.join(dir, base + ext);
                if (files.has(p)) possible.add(p);
              }
          }
        }
        const candidates = [...possible].sort();
        hints.push({ manifest, field, value, candidates });
        if (candidates.length === 1) entries.add(candidates[0]!);
      }
    }
    for (const field of ["main", "module", "bin", "exports"])
      if (Object.hasOwn(pkg, field)) visit(field, pkg[field]);
  }
  const conventional = [...files].filter((p) =>
    /^(src\/)?(index|main|app|server|bin)\.[cm]?[jt]sx?$/.test(p),
  );
  if (!hints.length && conventional.length === 1) entries.add(conventional[0]!);
  const report = {
    schema: "rustbucket/discovery-v1",
    project: root,
    reviewRequired: true,
    inventory: {
      entries: [...entries].sort(),
      sources,
      manifests,
      locks: lockfiles,
    },
    hints,
    conventional,
    skipped,
  };
  assert.ok(
    Buffer.byteLength(JSON.stringify(report)) <= 4194304,
    "Discovery evidence limit",
  );
  return report;
}

export async function discover(project: string, output: string) {
  const report = await inventory(project);
  await seal(await newOutput(output), report);
  return report;
}
