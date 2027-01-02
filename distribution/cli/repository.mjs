import assert from "node:assert/strict";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, relative, posix } from "node:path";
import { enumerate } from "../../dist/scripts/migration/discovery.js";
import {
  analyze,
  digest,
  engine,
  literal,
  scanSource,
} from "../../dist/scripts/migration/assessment.js";
import { strictJson } from "../../dist/scripts/migration/http-config.js";
import { decisionTemplate } from "../../dist/scripts/migration/handoff.js";
import { digest as sha } from "../implement/profile.mjs";
import { inspectBoundaries } from "../implement/algorithms.mjs";
import {
  destination,
  propose,
  candidatesMarkdown,
  literal as markdownPath,
} from "./onboard.mjs";
import { partition, resolver } from "./partition.mjs";

const MiB = 1024 * 1024;
function bytes(path, limit) {
  const stat = lstatSync(path);
  assert.ok(
    stat.isFile() && stat.size <= limit && realpathSync(path) === path,
    "Expected bounded regular file: " + path,
  );
  const data = readFileSync(path);
  assert.equal(data.length, stat.size, "File changed while reading");
  return data;
}
function contents(root, path) {
  return bytes(join(root, path), 4 * MiB);
}
async function snapshot(root) {
  const { sources, manifests, lockfiles, skipped } = await enumerate(
    root,
    100000,
  );
  assert.ok(sources.length, "No JS or TypeScript sources found");
  const files = [...sources, ...manifests, ...lockfiles].sort();
  assert.ok(files.length <= 20000, "Repository input limit");
  let size = 0;
  const inventory = Object.fromEntries(
    files.map((path) => {
      const data = contents(root, path);
      size += data.length;
      assert.ok(size <= 128 * MiB, "Repository byte limit");
      return [path, { bytes: data.length, sha256: sha(data) }];
    }),
  );
  return { inventory, sources, manifests, lockfiles, skipped };
}
function decode(root, file, state) {
  const data = contents(root, file);
  assert.equal(
    sha(data),
    state.inventory[file].sha256,
    "Project changed during assessment",
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(data);
}
function ancestors(file) {
  const dirs = [];
  let dir = posix.dirname(file);
  while (true) {
    dirs.push(dir);
    if (dir === ".") return dirs;
    dir = posix.dirname(dir);
  }
}
function context(state, owners) {
  const dirs = new Set(owners.flatMap((x) => ancestors(x ?? "package.json")));
  const select = (paths) => paths.filter((f) => dirs.has(posix.dirname(f)));
  const manifests = select(state.manifests),
    locks = select(state.lockfiles);
  assert.ok(manifests.length + locks.length <= 500, "Component metadata limit");
  const bytes = [...manifests, ...locks].reduce(
    (n, f) => n + state.inventory[f].bytes,
    0,
  );
  return { manifests, locks, bytes };
}
async function graph(root, state) {
  const packages = new Map();
  for (const file of state.manifests) {
    assert.ok(
      state.inventory[file].bytes <= MiB,
      "Package manifest limit: " + file,
    );
    const pkg = strictJson(decode(root, file, state));
    assert.ok(
      pkg && typeof pkg === "object" && !Array.isArray(pkg),
      "Invalid manifest: " + file,
    );
    packages.set(file, pkg);
  }
  const resolve = resolver(new Set(state.sources), packages);
  const nodes = new Map();
  let graphBytes = 0;
  for (const file of state.sources) {
    const owner =
      ancestors(file)
        .map((d) => posix.join(d, "package.json"))
        .find((f) => packages.has(f)) ?? null;
    const source = decode(root, file, state);
    const node = {
      file,
      owner,
      bytes: state.inventory[file].bytes,
      imports: [],
      findings: [],
      candidates: [],
      screen: "not-applicable",
    };
    const seen = new Set();
    const record = (kind, detail, loc) => {
      const key = JSON.stringify([kind, detail, loc.line, loc.column]);
      if (seen.has(key)) return;
      seen.add(key);
      node.findings.push({
        kind,
        detail,
        line: loc.line,
        column: loc.column,
        action: "block",
      });
    };
    try {
      node.ast = await scanSource(
        file,
        source,
        (_, n, syntax, value, typeOnly = false) => {
          const specifier = literal(value);
          const edge = {
            line: n.loc.start.line,
            column: n.loc.start.column + 1,
            syntax,
            typeOnly,
            specifier,
            ...resolve(file, owner, specifier),
          };
          node.imports.push(edge);
          if (edge.resolution !== "local")
            record(edge.resolution, specifier ?? "non-literal module", edge);
        },
        record,
      );
    } catch (e) {
      throw Error("Cannot scope " + file + ": " + e.message);
    }
    if (/\.[cm]?ts$/.test(file) && !/\.d\.[cm]?ts$/.test(file)) {
      node.screen = "uninspected";
      if (node.bytes <= 2 * MiB) {
        try {
          const result = await inspectBoundaries(source);
          node.candidates = result.candidates.map(({ name, kind }) => ({
            name,
            kind,
          }));
          node.screen = "screened";
        } catch {
          /* Record incomplete translation screening separately from AST coverage. */
        }
      }
      if (node.screen === "uninspected")
        record("screen-incomplete", "Manual boundary review required", {
          line: 0,
          column: 0,
        });
    }
    graphBytes += Buffer.byteLength(JSON.stringify(node));
    assert.ok(graphBytes <= 64 * MiB, "Dependency graph evidence limit");
    nodes.set(file, node);
  }
  return { nodes, packages };
}
function entries(files, incoming, nodes) {
  const usable = files.filter((x) => !/\.d\.[cm]?ts$/.test(x));
  const imported = new Set();
  for (const f of files)
    for (const e of nodes.get(f).imports) if (e.target) imported.add(e.target);
  const roots = usable.filter(
    (f) =>
      incoming.has(f) ||
      !imported.has(f) ||
      /(^|\/)(index|main|app|server|cli)\.[cm]?[jt]sx?$/.test(f),
  );
  return roots.length ? roots : usable.slice(0, 1);
}
const encode = (value) => JSON.stringify(value) + "\n";
async function build(root, dir) {
  const state = await snapshot(root);
  const { nodes, packages } = await graph(root, state);
  const contexts = new Map();
  const { parts, cycles, incoming } = partition(nodes, (owners) => {
    const key = JSON.stringify(owners);
    if (!contexts.has(key)) contexts.set(key, context(state, owners));
    return contexts.get(key);
  });
  const owner = new Map();
  for (const part of parts)
    for (const file of part.files) owner.set(file, part.id);
  const components = [],
    artifacts = new Map(),
    candidates = [];
  let total = 0;
  function emit(name, data) {
    const content = typeof data === "string" ? data : encode(data);
    const length = Buffer.byteLength(content);
    total += length;
    assert.ok(
      length <= 4 * MiB && total <= 192 * MiB,
      "Scope evidence limit: " + name,
    );
    artifacts.set(name, content);
  }
  for (const { id, files, context, cost, dependencies } of parts) {
    const { manifests, locks } = context;
    const inv = {
      sources: files,
      entries: entries(files, incoming, nodes),
      manifests,
      locks,
    };
    const { checks, problems } = propose(
      inv,
      packages.get("package.json") ?? {},
    );
    const config = {
      schema: "rustbucket/assessment-config-v1",
      project: relative(join(dir, id), root),
      ...inv,
      checks,
      timeoutMs: 120000,
      maxBytes: 1048576,
    };
    const sources = files.map((f) => nodes.get(f));
    const links = [];
    for (const node of sources) {
      for (const candidate of node.candidates)
        candidates.push({ file: node.file, component: id, ...candidate });
      for (const edge of node.imports) {
        if (edge.target && owner.get(edge.target) !== id) {
          links.push({
            file: node.file,
            line: edge.line,
            column: edge.column,
            target: edge.target,
            component: owner.get(edge.target),
            action: "block",
          });
        }
      }
    }
    emit(id + "/analysis.json", {
      schema: "rustbucket/component-v1",
      id,
      reviewRequired: true,
      sources,
      links,
    });
    emit(id + "/assessment.json", config);
    // Use genuine G3 evidence only when all four proposed checks have commands.
    // Missing checks stay visible. Never synthesize successful no-op checks.
    if (!problems.length) {
      const report = await analyze(config, root);
      for (const [file, hash] of Object.entries(report.inventory))
        assert.equal(
          hash,
          state.inventory[file].sha256,
          "Project changed during assessment",
        );
      emit(id + "/report.json", { sha256: digest(report), report });
      emit(id + "/decisions.template.json", decisionTemplate(report));
    }
    const first = posix.dirname(files[0]).split("/");
    const last = posix.dirname(files.at(-1)).split("/");
    let depth = 0;
    while (depth < first.length && first[depth] === last[depth]) depth++;
    components.push({
      id,
      directory: first.slice(0, depth).join("/") || ".",
      testFiles: files.filter((f) =>
        /(^|\/)(?:__tests__|tests?|spec)\/|\.(?:spec|test)\.[cm]?[jt]sx?$/i.test(
          f,
        ),
      ),
      consumers: [],
      sources: files.length,
      entries: inv.entries.length,
      bytes: cost.bytes,
      ast: cost.ast,
      imports: sources.reduce((n, f) => n + f.imports.length, 0),
      findings: sources.reduce((n, f) => n + f.findings.length, 0),
      links: links.length,
      dependencies,
      problems,
      assessed: !problems.length,
    });
  }
  const byId = new Map(components.map((c) => [c.id, c]));
  for (const c of components)
    for (const dep of c.dependencies) byId.get(dep).consumers.push(c.id);
  const sum = (k) => components.reduce((n, c) => n + c[k], 0);
  assert.equal(sum("sources"), state.sources.length);
  const totals = {
    sources: sum("sources"),
    testPaths: components.reduce((n, c) => n + c.testFiles.length, 0),
    ast: sum("ast"),
    imports: sum("imports"),
    components: parts.length,
    assessments: components.filter((c) => c.assessed).length,
    links: sum("links"),
    findings: sum("findings"),
    cycles: cycles.length,
    splitCycles: cycles.filter((c) => c.split).length,
    candidates: candidates.length,
    uninspected: [...nodes.values()].filter((n) => n.screen === "uninspected")
      .length,
    skipped: state.skipped.length,
  };
  emit(
    "review.md",
    [
      "# Repository assessment",
      "",
      "**Review required.** No project scripts ran. Each source belongs to one component. Dependency links and findings start blocked.",
      "",
      totals.sources +
        " sources across " +
        parts.length +
        " components. " +
        totals.links +
        " imports cross component boundaries. " +
        totals.splitCycles +
        " cycles span multiple components. Review each such cycle as one unit.",
      "",
      "| Component | Directory | Files | Test paths | Imports | Depends on | G3 status |",
      "| --- | --- | ---: | ---: | ---: | --- | --- |",
      ...components.map(
        (c) =>
          "| [" +
          c.id +
          "](" +
          c.id +
          "/analysis.json) | `" +
          markdownPath(c.directory) +
          "` | " +
          c.sources +
          " | " +
          c.testFiles.length +
          " | " +
          c.imports +
          " | " +
          (c.dependencies.join(", ") || "None") +
          " | " +
          (c.assessed ? "Review findings" : "Complete draft") +
          " |",
      ),
      "",
      "## Candidate boundaries",
      "",
      candidatesMarkdown(candidates),
      "",
      "Review scope.json for excluded paths, cycles, missing checks and candidate ownership. Check analysis.json for import targets, dynamic or ambiguous imports and incomplete screening. Cross-component dependencies remain obligations even if a component report passes audit.",
      "",
      "Copy a draft before editing it. Review entries, tests, manifests, lockfiles and replacement inputs. Static coverage cannot authorize migration or cutover.",
      "",
    ].join("\n"),
  );
  const tool = await engine();
  const modules = [
    "repository.mjs",
    "onboard.mjs",
    "partition.mjs",
    "../implement/algorithms.mjs",
    "../../dist/scripts/migration/discovery.js",
    "../../dist/scripts/migration/handoff.js",
  ];
  tool.scopeModules = Object.fromEntries(
    modules.map((p) => [p, sha(readFileSync(new URL(p, import.meta.url)))]),
  );
  const index = {
    schema: "rustbucket/repository-v1",
    project: root,
    reviewRequired: true,
    engine: tool,
    inventory: state.inventory,
    skipped: state.skipped,
    totals,
    components,
    cycles,
    candidates,
    artifacts: Object.fromEntries(
      [...artifacts].map(([file, data]) => [file, sha(data)]),
    ),
  };
  const content = encode(index);
  assert.ok(Buffer.byteLength(content) <= 16 * MiB, "Scope index limit");
  assert.deepEqual(
    await snapshot(root),
    state,
    "Project changed during assessment",
  );
  artifacts.set("scope.json", content);
  return { artifacts, pin: sha(content), totals, components };
}

export async function scope(project, output) {
  const root = realpathSync(project),
    dir = destination(root, output);
  const { artifacts, pin, totals, components } = await build(root, dir);
  mkdirSync(dir, { mode: 0o700 });
  for (const part of components) mkdirSync(join(dir, part.id), { mode: 0o700 });
  for (const [path, data] of artifacts)
    writeFileSync(join(dir, path), data, { mode: 0o600, flag: "wx" });
  return { status: "review-required", pin, ...totals };
}

export async function auditScope(output, pin) {
  const result = await replayScope(output, pin);
  return { status: "audited", pin, ...result.totals };
}

export async function replayScope(output, pin) {
  const dir = realpathSync(output);
  const index = bytes(join(dir, "scope.json"), 16 * MiB);
  assert.equal(sha(index), pin, "Scope pin mismatch");
  const { project, schema } = JSON.parse(index);
  assert.equal(schema, "rustbucket/repository-v1");
  assert.equal(realpathSync(project), project, "Project moved");
  const result = await build(project, dir);
  assert.equal(result.pin, pin, "Project, engine or graph changed");
  const expected = new Set([
    ...result.artifacts.keys(),
    ...result.components.map((c) => c.id),
  ]);
  for (const folder of ["", ...result.components.map((c) => c.id)]) {
    assert.ok(
      lstatSync(join(dir, folder)).isDirectory(),
      "Linked evidence directory",
    );
    for (const entry of readdirSync(join(dir, folder)))
      assert.ok(
        expected.delete(posix.join(folder, entry)),
        "Unexpected evidence file",
      );
  }
  assert.equal(expected.size, 0, "Missing evidence");
  for (const [name, data] of result.artifacts)
    assert.ok(
      bytes(join(dir, name), 16 * MiB).equals(Buffer.from(data)),
      "Evidence changed: " + name,
    );
  return result;
}
