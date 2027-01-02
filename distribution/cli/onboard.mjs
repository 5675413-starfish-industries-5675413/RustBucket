import assert from "node:assert/strict";
import {
  mkdirSync,
  realpathSync,
  writeFileSync,
  lstatSync,
  readFileSync,
} from "node:fs";
import { join, relative, resolve, dirname, basename, sep } from "node:path";
import { inventory } from "../../dist/scripts/migration/discovery.js";
import {
  analyze,
  readJson,
  seal,
  validateAssessmentConfig,
  digest,
} from "../../dist/scripts/migration/assessment.js";
import { decisionTemplate } from "../../dist/scripts/migration/handoff.js";
import { inspectBoundaries } from "../implement/algorithms.mjs";
import { digest as sha } from "../implement/profile.mjs";
import { pinned } from "../implement/capture.mjs";

export function destination(root, out) {
  const path = resolve(out);
  const target = join(realpathSync(dirname(path)), basename(path));
  const rel = relative(root, target);
  assert.ok(
    rel === ".." || rel.startsWith(".." + sep),
    "Choose a new directory outside the project",
  );
  return target;
}
function save(dir, name, content) {
  const bytes =
    typeof content === "string"
      ? content
      : JSON.stringify(content, null, 2) + "\n";
  assert.ok(
    Buffer.byteLength(bytes) <= 4194304,
    "Draft too large. Choose a smaller component.",
  );
  writeFileSync(join(dir, name), bytes, { flag: "wx", mode: 0o600 });
  return sha(bytes);
}
function read(root, key) {
  const path = join(root, key);
  assert.equal(realpathSync(path), path, "Unexpected project link");
  const stat = lstatSync(path);
  assert.ok(
    stat.isFile() && stat.size <= 4194304,
    "Expected a regular file up to 4 MiB",
  );
  const bytes = readFileSync(path);
  assert.equal(bytes.length, stat.size);
  return bytes;
}
async function snapshot(root) {
  const found = await inventory(root);
  const { inventory: inv } = found;
  // Match split CJS/ESM builds only against enumerated, unique sources.
  const hints = found.hints.map(({ manifest, field, candidates, value }) => {
    const m =
      manifest === "package.json" &&
      value.match(/^(?:\.\/)?dist\/(?:esm|cjs)\/([a-zA-Z0-9_/-]+)\.[cm]?js$/);
    if (!candidates.length && m) {
      candidates = inv.sources.filter(
        (f) => f.replace(/\.[cm]?[jt]sx?$/, "") === "src/" + m[1],
      );
      if (candidates.length === 1 && !inv.entries.includes(candidates[0]))
        inv.entries.push(candidates[0]);
    }
    return { manifest, field, candidates };
  });
  inv.entries.sort();
  const files = {};
  let total = 0;
  for (const key of [...inv.sources, ...inv.manifests, ...inv.locks].sort()) {
    const data = read(root, key);
    total += data.length;
    assert.ok(total <= 16777216, "Choose a component below 16 MiB");
    files[key] = sha(data);
  }
  return {
    inv,
    files,
    skipped: found.skipped,
    hints,
    unresolved: hints.filter((h) => h.candidates.length !== 1).length,
  };
}
export function propose(inv, pkg) {
  const byLock = {
    "package-lock.json": "npm",
    "npm-shrinkwrap.json": "npm",
    "pnpm-lock.yaml": "pnpm",
    "yarn.lock": "yarn",
    "bun.lock": "bun",
  };
  const declared = pkg.packageManager;
  const manager = inv.locks.length === 1 ? byLock[inv.locks[0]] : undefined;
  const problems = [];
  if (!inv.entries.length)
    problems.push("Set entries to the original JS or TS entry paths.");
  if (!inv.manifests.includes("package.json"))
    problems.push(
      "Choose a project with a root package.json or enter check commands manually.",
    );
  const resolved =
    manager &&
    (!declared ||
      (typeof declared === "string" && declared.startsWith(manager + "@"))) &&
    !pkg.workspaces &&
    inv.manifests.length === 1;
  if (!resolved)
    problems.push(
      "Confirm the package manager and workspace. Supply the four check commands.",
    );
  const checks = [];
  for (const kind of ["build", "test"]) {
    const script = pkg.scripts?.[kind];
    const supplied =
      typeof script === "string" &&
      script.trim() &&
      !script.includes("Error: no test specified");
    if (!supplied)
      problems.push("Supply the " + kind + " command for each stage.");
    for (const stage of ["original", "replacement"]) {
      checks.push({
        id: stage + "-" + kind,
        stage,
        kind,
        command: resolved && supplied ? [manager, "run", kind] : [],
        sources: [...inv.sources],
      });
    }
  }
  return { checks, manager: resolved ? manager : null, problems };
}
export const literal = (s) =>
  String(s).replace(/[^a-zA-Z0-9_./-]/gu, (c) =>
    encodeURIComponent(c).replace(
      /[!'()*]/g,
      (t) => "%" + t.codePointAt(0).toString(16),
    ),
  );
export function candidatesMarkdown(rows) {
  return rows.length
    ? [
        "| Source | Export | Pattern |",
        "| --- | --- | --- |",
        ...rows
          .slice(0, 40)
          .map(
            (r) =>
              "| " +
              [r.file, r.name, r.kind]
                .map((x) => "\x60" + literal(x) + "\x60")
                .join(" | ") +
              " |",
          ),
        "",
        "Paths are percent-encoded. The JSON inventory contains all candidates.",
      ].join("\n")
    : "No supported pattern was detected. Review the component manually.";
}
export async function initialize(project, output) {
  const root = realpathSync(project),
    dir = destination(root, output);
  const state = await snapshot(root);
  const { inv } = state;
  assert.ok(inv.sources.length, "No JS or TypeScript sources found");
  const pkg = inv.manifests.includes("package.json")
    ? await readJson(join(root, "package.json"), 1048576)
    : {};
  const { checks, manager, problems } = propose(inv, pkg);
  const draft = {
    schema: "rustbucket/assessment-config-v1",
    project: relative(dir, root),
    ...inv,
    checks,
    timeoutMs: 120000,
    maxBytes: 1048576,
  };
  const boundaries = [],
    uninspected = [];
  for (const file of inv.sources) {
    if (!/\.[cm]?ts$/.test(file) || /\.d\.[cm]?ts$/.test(file)) continue;
    const source = read(root, file);
    if (source.length > 2097152) {
      uninspected.push(file);
      continue;
    }
    try {
      const result = await inspectBoundaries(
        new TextDecoder("utf-8", { fatal: true }).decode(source),
      );
      for (const { name, kind } of result.candidates)
        boundaries.push({ file, name, kind });
    } catch {
      uninspected.push(file);
    }
  }
  assert.deepEqual(
    await snapshot(root),
    state,
    "Source changed during discovery",
  );
  if (!problems.length) validateAssessmentConfig(draft);
  const index = {
    schema: "rustbucket/onboarding-v1",
    project: draft.project,
    ...state,
    manager,
    boundaries,
    uninspected,
    problems,
  };
  mkdirSync(dir, { mode: 0o700 });
  save(dir, "assessment.json", draft);
  const pin = save(dir, "project.json", index);
  save(
    dir,
    "README.md",
    [
      "# Project onboarding",
      "",
      "Review required. No project code ran.",
      "",
      inv.sources.length +
        " sources, " +
        inv.entries.length +
        " proposed entries, " +
        state.unresolved +
        " unresolved package hints, " +
        state.skipped.length +
        " skipped paths.",
      "",
      "## Before assessment",
      "",
      "- Review assessment.json and inspect project.json for skipped files. Confirm the entry points and both stages' check commands and inputs.",
      "- " +
        (manager
          ? "Suggested package manager is " +
            manager +
            ". Check the root build and test scripts."
          : "No unambiguous manager was selected."),
      ...problems.map((x) => "- " + x),
      "- Check native build inputs and tests before creating a handoff. Commands are suggestions only.",
      "",
      "## Possible boundaries",
      "",
      candidatesMarkdown(boundaries),
      "",
      uninspected.length +
        " TypeScript files could not be screened. Static matches do not establish speed or correctness.",
      "",
      "## Next",
      "",
      "Run from this directory after reviewing the draft. Use a new sibling destination.",
      "",
      "\x60\x60\x60sh",
      "rustbucket plan . " + pin + " ../assessment-run",
      "\x60\x60\x60",
      "",
    ].join("\n"),
  );
  return {
    schema: index.schema,
    status: "review-required",
    pin,
    manager,
    sources: inv.sources.length,
    entries: inv.entries.length,
    candidates: boundaries.length,
    uninspected: uninspected.length,
    unresolved: state.unresolved,
    problems,
    next: "Review README.md and assessment.json, then run rustbucket plan.",
  };
}
export async function plan(directory, pin, output) {
  const input = realpathSync(directory);
  const index = pinned(join(input, "project.json"), pin, 4194304);
  assert.equal(index.schema, "rustbucket/onboarding-v1");
  const root = realpathSync(resolve(input, index.project));
  const dir = destination(root, output);
  const draft = join(input, "assessment.json");
  assert.ok(lstatSync(draft).isFile(), "Expected a regular assessment.json");
  const cfg = await readJson(draft);
  assert.equal(
    cfg.project,
    index.project,
    "Do not redirect the project. Run init again.",
  );
  for (const key of ["sources", "manifests", "locks"])
    assert.deepEqual(
      cfg[key],
      index.inv[key],
      "Inventory changed. Run init again.",
    );
  assert.ok(
    cfg.entries.length && cfg.checks.every((c) => c.command.length),
    "Complete entries and check commands in assessment.json before planning.",
  );
  validateAssessmentConfig(cfg);
  assert.ok(
    cfg.entries.every((x) => !/\.d\.[cm]?ts$/.test(x)),
    "A declaration is not an entry point",
  );
  for (const c of cfg.checks)
    if (c.stage === "original")
      assert.ok(
        c.sources.every((f) => Object.hasOwn(index.files, f)),
        "Original check input outside inventory",
      );
  const verify = async () => {
    const state = await snapshot(root);
    assert.deepEqual(
      state.files,
      index.files,
      "Project changed. Re-run init and review the new inventory.",
    );
  };
  await verify();
  const result = await analyze(cfg, root);
  await verify();
  assert.deepEqual(
    result.inventory,
    index.files,
    "Assessment inventory mismatch",
  );
  const template = decisionTemplate(result);
  const kinds = Object.create(null);
  for (const f of result.findings) kinds[f.kind] = (kinds[f.kind] ?? 0) + 1;
  mkdirSync(dir, { mode: 0o700 });
  await seal(dir, result);
  save(dir, "decisions.template.json", template);
  save(
    dir,
    "review.md",
    [
      "# Migration assessment",
      "",
      "**Review required** · " +
        result.findings.length +
        " findings · " +
        result.imports.length +
        " imports",
      "",
      "No scripts ran. Each finding starts blocked. Review original tests and replacement build inputs before executing a handoff.",
      "",
      "| Finding | Count |",
      "| --- | ---: |",
      ...Object.entries(kinds)
        .sort()
        .map(([k, n]) => "| " + literal(k) + " | " + n + " |"),
      "",
      "## Candidate boundaries",
      "",
      candidatesMarkdown(index.boundaries),
      "",
      "## Next",
      "",
      "Run \x60rustbucket assess audit .\x60 from this directory. Review report.json and copy decisions.template.json before editing. Define a command or HTTP verification contract. Use \x60rustbucket help assess\x60 for the handoff syntax.",
      "",
      "Inventory pin \x60" + pin + "\x60",
      "",
    ].join("\n"),
  );
  return {
    schema: "rustbucket/plan-v1",
    status: "review-required",
    assessment: digest(result),
    imports: result.imports.length,
    findings: result.findings.length,
    candidates: index.boundaries.length,
    next: "Open review.md. All findings start blocked.",
  };
}
