// Resolve only enumerated files. No import, require.resolve or project config execution.
import assert from "node:assert/strict";
import { isBuiltin } from "node:module";
import { posix } from "node:path";

const extensions = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".d.ts",
  ".d.mts",
  ".d.cts",
];
const nameOf = (s) =>
  s
    .split("/")
    .slice(0, s.startsWith("@") ? 2 : 1)
    .join("/");
export function resolver(files, manifests) {
  const packages = new Map();
  for (const [file, pkg] of manifests) {
    if (typeof pkg.name !== "string" || !pkg.name) continue;
    if (!packages.has(pkg.name)) packages.set(pkg.name, []);
    packages.get(pkg.name).push(file);
  }
  function intersect(path, found) {
    const add = (p) => {
      if (files.has(p)) found.add(p);
    };
    add(path);
    if (/\.[cm]?jsx?$/.test(path)) {
      for (const ext of extensions.filter((x) => x.includes("ts")))
        add(path.replace(/\.[cm]?jsx?$/, ext));
    } else {
      for (const ext of extensions) {
        add(path + ext);
        add(posix.join(path, "index" + ext));
      }
    }
  }
  function metadata(manifest, value, found, depth = 0) {
    assert.ok(depth < 24, "Entry metadata depth limit");
    if (
      typeof value === "string" &&
      !value.startsWith("/") &&
      !value.includes("*") &&
      !value.includes("\\") &&
      !value.split("/").includes("..")
    ) {
      const dir = posix.dirname(manifest);
      intersect(posix.join(dir, value), found);
      const mapped = value.replace(
        /^(?:\.\/)?(?:dist|build|out)\/(?:cjs\/|esm\/)?/,
        "src/",
      );
      if (mapped !== value) intersect(posix.join(dir, mapped), found);
    } else if (value && typeof value === "object") {
      for (const v of Object.values(value))
        metadata(manifest, v, found, depth + 1);
    }
  }
  const cache = new Map();
  return (file, owner, specifier) => {
    if (specifier === null) return { resolution: "dynamic" };
    if (isBuiltin(specifier)) return { resolution: "builtin" };
    const relative =
      specifier === "." || specifier === ".." || /^\.\.?\//.test(specifier);
    const key = JSON.stringify([
      relative ? posix.dirname(file) : owner,
      specifier,
    ]);
    if (cache.has(key)) return cache.get(key);
    const pkg = manifests.get(owner);
    const found = new Set();
    let via = "relative";
    if (relative) {
      intersect(posix.join(posix.dirname(file), specifier), found);
    } else if (specifier.startsWith("#")) {
      via = "package-import";
      if (pkg?.imports && Object.hasOwn(pkg.imports, specifier))
        metadata(owner, pkg.imports[specifier], found);
    } else {
      via = "workspace";
      const name = nameOf(specifier),
        matches = packages.get(name) ?? [];
      if (matches.length > 1) return { resolution: "ambiguous", via };
      if (matches.length === 1) {
        const path = matches[0],
          target = manifests.get(path);
        const sub = "." + specifier.slice(name.length);
        if (
          target.exports &&
          typeof target.exports === "object" &&
          Object.hasOwn(target.exports, sub)
        )
          metadata(path, target.exports[sub], found);
        else if (sub === "." && !target.exports) {
          for (const field of ["main", "module", "types"])
            metadata(path, target[field], found);
          if (!target.main && !target.module && !target.types)
            intersect(posix.dirname(path), found);
        } else if (
          sub === "." &&
          !Object.keys(target.exports ?? {}).some((k) => k.startsWith("."))
        )
          metadata(path, target.exports, found);
      } else if (
        [
          "dependencies",
          "devDependencies",
          "optionalDependencies",
          "peerDependencies",
        ].some((field) => Object.hasOwn(pkg?.[field] ?? {}, name))
      )
        return { resolution: "external" };
    }
    const result =
      found.size === 1
        ? { resolution: "local", target: [...found][0], via }
        : found.size > 1
          ? { resolution: "ambiguous", via }
          : { resolution: "unresolved" };
    cache.set(key, result);
    return result;
  };
}

// Iterative Kosaraju. Reverse finishing order on the transpose finds cycles
// without consuming the JS stack on long re-export chains.
export function groups(nodes) {
  const edges = new Map(),
    reverse = new Map();
  for (const file of nodes.keys()) reverse.set(file, []);
  for (const [file, node] of nodes) {
    const deps = [
      ...new Set(node.imports.flatMap((i) => (i.target ? [i.target] : []))),
    ].sort();
    edges.set(file, deps);
    for (const dep of deps) reverse.get(dep).push(file);
  }
  const visited = new Set(),
    order = [];
  for (const start of nodes.keys()) {
    const stack = [[start, false]];
    while (stack.length) {
      const [file, done] = stack.pop();
      if (done) {
        order.push(file);
        continue;
      }
      if (visited.has(file)) continue;
      visited.add(file);
      stack.push([file, true]);
      for (const next of edges.get(file))
        if (!visited.has(next)) stack.push([next, false]);
    }
  }
  const result = [];
  while (order.length) {
    const start = order.pop();
    if (!visited.delete(start)) continue;
    const files = [],
      stack = [start];
    while (stack.length) {
      const file = stack.pop();
      files.push(file);
      for (const next of reverse.get(file))
        if (visited.delete(next)) stack.push(next);
    }
    result.push(files.sort());
  }
  return result.reverse();
}

const empty = () => ({ sources: 0, bytes: 0, ast: 0, evidence: 0 });
function add(a, b) {
  return {
    sources: a.sources + b.sources,
    bytes: a.bytes + b.bytes,
    ast: a.ast + b.ast,
    evidence: a.evidence + b.evidence,
  };
}
const fits = (x) =>
  x.sources <= 500 &&
  x.bytes <= 16777216 &&
  x.ast <= 200000 &&
  x.evidence <= 3800000;

export function partition(nodes, metadata) {
  const parts = [],
    active = new Map(),
    assignment = new Map(),
    cycles = [];
  const cost = (file) => {
    const n = nodes.get(file);
    return {
      sources: 1,
      bytes: n.bytes,
      ast: n.ast,
      // Reserve room for explicit cross-component links and the G3 finding
      // at each non-local boundary, including repeated long path names.
      evidence:
        Buffer.byteLength(JSON.stringify(n)) +
        2 +
        (n.imports.length + (n.findings?.length ?? 0)) *
          (160 + Buffer.byteLength(JSON.stringify(file))) +
        n.imports.reduce(
          (sum, i) =>
            sum + (i.target ? Buffer.byteLength(JSON.stringify(i.target)) : 0),
          0,
        ),
    };
  };
  for (const files of groups(nodes)) {
    const owners = [...new Set(files.map((f) => nodes.get(f).owner))];
    const owner = owners.length === 1 ? owners[0] : null;
    const context = metadata(owners);
    const overhead = { ...empty(), bytes: context.bytes };
    const size = files.reduce((sum, file) => add(sum, cost(file)), empty());
    const split = !fits(add(overhead, size));
    if (files.length > 1) cycles.push({ files, split });
    const folder = posix
      .relative(owner ? posix.dirname(owner) : ".", posix.dirname(files[0]))
      .replace(/^src\//, "")
      .split("/")[0];
    const key = JSON.stringify([owners, folder]);
    let part = active.get(key);
    // A dependency cannot point forward after coalescing unrelated groups.
    if (
      part &&
      files.some((file) =>
        nodes
          .get(file)
          .imports.some((i) => assignment.get(i.target) > part.index),
      )
    )
      part = null;
    if (split || !part || !fits(add(part.cost, size))) part = null;
    for (const file of files) {
      const item = cost(file);
      if (!part || !fits(add(part.cost, item))) {
        assert.ok(
          fits(add(overhead, item)),
          "Single source exceeds a component budget: " + file,
        );
        part = {
          index: parts.length,
          id: "part-" + String(parts.length + 1).padStart(4, "0"),
          files: [],
          context,
          cost: overhead,
        };
        parts.push(part);
        if (!split) active.set(key, part);
      }
      part.cost = add(part.cost, item);
      part.files.push(file);
      assignment.set(file, part.index);
    }
  }
  assert.equal(assignment.size, nodes.size);
  const incoming = new Set();
  for (const part of parts) {
    const deps = new Set();
    for (const file of part.files)
      for (const edge of nodes.get(file).imports) {
        if (!edge.target) continue;
        const other = parts[assignment.get(edge.target)];
        if (other !== part) {
          deps.add(other.id);
          incoming.add(edge.target);
        }
      }
    part.files.sort();
    part.dependencies = [...deps].sort();
  }
  return { parts, cycles, incoming };
}
