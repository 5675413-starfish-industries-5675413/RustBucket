import type {
  analyze as Analyze,
  Definition,
} from "@typescript-eslint/scope-manager";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { hash } from "../scripts/migration/runner.js";

// Checkout builds resolve the toolkit's isolated installation. An installed
// tarball resolves its own dependencies via normal parent lookup.
const require = createRequire(
  new URL("../../distribution/package.json", import.meta.url),
);
const resolver = "@typescript-eslint/scope-manager";
const analyze: typeof Analyze = require(resolver).analyze;
export async function scopeEngine() {
  const pkg = require.resolve(resolver + "/package.json");
  const { version } = JSON.parse(await readFile(pkg, "utf8"));
  // The CommonJS entry primarily re-exports these modules.
  const files = [
    "index.js",
    "analyze.js",
    "referencer/Referencer.js",
    "scope/ScopeBase.js",
  ];
  const hashes = await Promise.all(
    files.map(async (path) => [
      path,
      hash(await readFile(join(dirname(pkg), "dist", path))),
    ]),
  );
  return { name: resolver, version, hashes: Object.fromEntries(hashes) };
}

function erased(def: Definition) {
  if (!def.isVariableDefinition) return true;
  if ("declare" in def.node && def.node.declare) return true;
  if (def.parent && "declare" in def.parent && def.parent.declare) return true;
  return (
    def.type === "ImportBinding" &&
    (def.parent.importKind === "type" ||
      ("importKind" in def.node && def.node.importKind === "type"))
  );
}

// Map by identifier identity, never by spelling or source line. Type-only and
// ambient declarations provide no runtime binding. Missing references stay
// visible so incomplete parser coverage cannot silence a boundary.
export function runtimeNames(ast: unknown) {
  const manager = analyze(ast as Parameters<typeof analyze>[0], {
    sourceType: "module",
    lib: [],
  });
  const names = new WeakMap<object, string | null>();
  const aliases: [object, object][] = [];
  const factories: [object, object & { name: string }][] = [];
  const reassigned = new WeakSet<object>();
  for (const s of manager.scopes)
    for (const r of s.references) {
      if (r.resolved && r.isWrite() && !r.init) reassigned.add(r.resolved);
    }
  for (const scope of manager.scopes)
    for (const ref of scope.references) {
      if (!ref.isValueReference || !ref.isRead()) continue;
      const id = ref.identifier;
      const defs = ref.resolved?.defs.filter((d) => !erased(d)) ?? [];
      if (!defs.length) continue;
      const def = defs[0]!;
      if (
        def.type === "ImportBinding" &&
        def.parent.type === "ImportDeclaration" &&
        def.node.type === "ImportSpecifier" &&
        def.node.imported.type === "Identifier"
      ) {
        const name = def.node.imported.name;
        if (
          ["node:module", "module"].includes(def.parent.source.value) &&
          name === "createRequire"
        ) {
          names.set(id, "createRequire");
          continue;
        }
        if (
          ["node:worker_threads", "worker_threads"].includes(
            def.parent.source.value,
          ) &&
          name === "Worker"
        ) {
          names.set(id, "Worker");
          continue;
        }
      }
      if (def.type === "Variable") {
        const init = def.node.init;
        if (
          def.node.id.type === "Identifier" &&
          def.parent.kind === "const" &&
          init?.type === "Identifier"
        ) {
          aliases.push([id, init]);
          continue;
        }
        // A loader factory, reassignment or globalThis alias may still invoke a
        // host API. Preserve these indicators rather than treating them as safe.
        if (
          init?.type === "CallExpression" &&
          init.callee.type === "Identifier"
        ) {
          factories.push([id, init.callee]);
          continue;
        }
        if (
          (init &&
            [
              "MemberExpression",
              "CallExpression",
              "ConditionalExpression",
            ].includes(init.type)) ||
          reassigned.has(ref.resolved!)
        )
          continue;
      }
      names.set(id, null);
    }
  // Resolve simple direct const aliases after all scopes, including closures.
  const get = (id: object & { name?: unknown }) =>
    names.has(id) ? names.get(id) : id.name;
  for (const [id, callee] of factories)
    if (get(callee) === "createRequire") names.set(id, "require");
  for (const [id, target] of aliases) {
    const name = get(target);
    if (typeof name === "string" || name === null) names.set(id, name);
  }
  return (id: Record<string, unknown> | null) => (id ? get(id) : undefined);
}
