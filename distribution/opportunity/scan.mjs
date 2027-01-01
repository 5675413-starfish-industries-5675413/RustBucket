import assert from "node:assert/strict";
import { readFileSync, lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parsers } from "prettier/plugins/typescript";
import { inventory } from "../../dist/scripts/migration/discovery.js";
import { runtimeNames } from "../../dist/distribution/scope.js";
import { sha, hash, pathName } from "../decision/protocol.mjs";

export function read(file, max = 8388608) {
  const stat = lstatSync(file);
  assert.ok(stat.isFile() && stat.size <= max, "expected bounded regular file");
  return readFileSync(file);
}
export const json = (file) => JSON.parse(read(file));
export function local(root, name) {
  pathName(name);
  const f = join(root, name);
  assert.equal(realpathSync(f), f, "symlink in project path");
  return f;
}
export function snapshot(root, names) {
  let total = 0;
  return Object.fromEntries(
    names.map((name) => {
      const data = read(local(root, name), 16777216);
      total += data.length;
      assert.ok(total <= 64 * 1024 * 1024, "snapshot too large");
      return [name, sha(data)];
    }),
  );
}
const supported = /\.(?:js|mjs|ts|mts)$/;
function flags(fn, resolve, imports) {
  const reasons = new Set();
  if (fn.async || fn.generator) reasons.add("async-or-generator");
  if (fn.params.length !== 1 || fn.params[0]?.type === "RestElement")
    reasons.add("requires-one-argument");
  const stack = [fn.body, ...fn.params];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (node.type === "ThisExpression" || node.type === "Super")
      reasons.add("receiver");
    if (
      ["ImportExpression", "AwaitExpression", "YieldExpression"].includes(
        node.type,
      )
    )
      reasons.add("runtime-boundary");
    if (node.type === "Identifier" && imports.has(node.name))
      reasons.add("host-import");
    if (
      node.type === "Identifier" &&
      [
        "process",
        "window",
        "document",
        "fetch",
        "require",
        "globalThis",
        "eval",
        "WebSocket",
        "Worker",
        "localStorage",
        "setTimeout",
        "setInterval",
      ].includes(resolve(node))
    )
      reasons.add("host-api");
    if (
      (node.type === "AssignmentExpression" &&
        node.left.type === "MemberExpression") ||
      (node.type === "UpdateExpression" &&
        node.argument.type === "MemberExpression") ||
      (node.type === "UnaryExpression" && node.operator === "delete")
    )
      reasons.add("member-write");
    if (
      node.type === "CallExpression" &&
      node.callee?.type === "MemberExpression" &&
      ["random", "now"].includes(node.callee.property?.name)
    )
      reasons.add("nondeterministic");
    for (const [key, value] of Object.entries(node))
      if (
        !["loc", "range", "parent", "comments", "tokens"].includes(key) &&
        value &&
        typeof value === "object"
      )
        stack.push(value);
  }
  return [...reasons].sort();
}
export async function inspect(root) {
  const { inventory: inv, skipped } = await inventory(root);
  const files = [...inv.sources, ...inv.manifests, ...inv.locks].sort();
  const sources = snapshot(root, files);
  const candidates = [],
    unparsed = [];
  for (const file of inv.sources) {
    if (!supported.test(file) || /\.d\.[cm]?ts$/.test(file)) {
      unparsed.push(file);
      continue;
    }
    let ast, resolve;
    try {
      ast = await parsers.typescript.parse(
        read(local(root, file), 4194304).toString("utf8"),
        { filepath: file },
      );
      resolve = runtimeNames(ast);
    } catch {
      unparsed.push(file);
      continue;
    }
    const imports = new Set();
    for (const item of ast.body)
      if (
        item.type === "ImportDeclaration" &&
        !item.source.value.startsWith(".")
      )
        for (const spec of item.specifiers) imports.add(spec.local.name);
    function add(fn, name, exported) {
      if (!name || !fn?.body) return;
      const [start, end] = fn.range;
      const reasons = flags(fn, resolve, imports);
      if (!exported) reasons.push("not-direct-export");
      if (!/^[A-Za-z_$][\w$]*$/.test(name)) reasons.push("export-name");
      const { line, column } = fn.loc.start;
      candidates.push({
        id: "fn-" + hash([file, start, end, name]).slice(0, 16),
        file,
        name,
        line,
        column: column + 1,
        body: fn.body.loc.start,
        start,
        end,
        reasons,
      });
    }
    for (const item of ast.body) {
      const exported = item.type === "ExportNamedDeclaration";
      const declaration =
        exported || item.type === "ExportDefaultDeclaration"
          ? item.declaration
          : item;
      if (declaration?.type === "FunctionDeclaration")
        add(declaration, declaration.id?.name, exported);
      if (declaration?.type === "VariableDeclaration")
        for (const v of declaration.declarations) {
          if (
            v.id.type === "Identifier" &&
            ["FunctionExpression", "ArrowFunctionExpression"].includes(
              v.init?.type,
            )
          )
            add(v.init, v.id.name, exported && declaration.kind === "const");
        }
    }
  }
  assert.ok(
    candidates.length <= 2000,
    "scope the project to 2000 functions or fewer",
  );
  return {
    schema: "rustbucket/opportunity-scan-v1",
    entries: inv.entries,
    sources,
    candidates,
    skipped,
    unparsed,
  };
}
