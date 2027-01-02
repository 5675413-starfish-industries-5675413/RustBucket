import assert from "node:assert/strict";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { groups } from "./partition.mjs";
import { replayScope } from "./repository.mjs";
import { destination, literal } from "./onboard.mjs";
import { digest } from "../implement/profile.mjs";
import { read, local } from "../opportunity/scan.mjs";
import { pathName } from "../decision/protocol.mjs";

const encode = (data) => JSON.stringify(data) + "\n";
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (values) => [...new Set(values)].sort();

// Condense again at component granularity. Even a split cycle is one
// verification and rollback unit. Kosaraju returns dependencies first.
export function schedule(components) {
  const graph = new Map(
    components.map((c) => [
      c.id,
      { imports: c.dependencies.map((target) => ({ target })) },
    ]),
  );
  const byId = new Map(components.map((c) => [c.id, c]));
  const owner = new Map(),
    units = [],
    waves = [];
  for (const members of groups(graph)) {
    const id = "unit-" + String(units.length + 1).padStart(5, "0");
    const deps = new Set();
    const unit = { id, members, dependencies: [], consumers: [], wave: 1 };
    for (const c of members) owner.set(c, unit);
    for (const c of members)
      for (const dep of byId.get(c).dependencies) {
        const other = owner.get(dep);
        assert.ok(other, "Dependency order");
        if (other !== unit) deps.add(other);
      }
    for (const dep of deps) {
      unit.dependencies.push(dep.id);
      unit.wave = Math.max(unit.wave, dep.wave + 1);
      dep.consumers.push(id);
    }
    unit.dependencies.sort();
    units.push(unit);
    (waves[unit.wave - 1] ??= []).push(id);
  }
  return { units, waves, owner };
}

export function prioritize(index, schedule) {
  const { units, owner } = schedule;
  const parts = new Map(index.components.map((c) => [c.id, c]));
  const ids = new Map(units.map((u) => [u.id, u]));
  const tests = new Set(index.components.flatMap((c) => c.testFiles));
  let budget = 0;
  const candidates = index.candidates.map((c) => {
    const unit = owner.get(c.component);
    if (!unit.verify) {
      const reached = new Set([unit.id]);
      let testPaths = 0,
        missing = 0,
        findings = 0,
        links = 0,
        affected = 0;
      for (const id of reached) {
        const u = ids.get(id);
        budget += u.members.length + u.consumers.length;
        assert.ok(budget <= 2000000, "Impact analysis budget exceeded");
        for (const next of u.consumers) reached.add(next);
        for (const key of u.members) {
          const p = parts.get(key);
          affected++;
          testPaths += p.testFiles.length;
          missing += Number(!p.assessed);
          findings += p.findings;
          links += p.links;
        }
      }
      unit.verify = {
        affectedUnits: sorted(reached),
        checkOrder: [...reached]
          .map((id) => ids.get(id))
          .sort((a, b) => a.wave - b.wave || compare(a.id, b.id))
          .flatMap((u) => u.members),
        affected,
        missing,
        testPaths,
        findings,
        links,
      };
    }
    const metrics = unit.verify;
    let eligible = true;
    try {
      pathName(c.file);
    } catch {
      eligible = false;
    }
    const gaps = [];
    if (!eligible) gaps.push("unsupported-patch-path");
    if (tests.has(c.file)) gaps.push("test-source");
    if (!parts.get(c.component).assessed) gaps.push("missing-owner-checks");
    if (metrics.missing) gaps.push("missing-affected-checks");
    if (!metrics.testPaths) gaps.push("no-test-path-hint");
    return {
      ...c,
      unit: unit.id,
      wave: unit.wave,
      gaps,
      priority: [
        Number(!eligible || gaps.includes("test-source")),
        Number(!parts.get(c.component).assessed),
        metrics.missing,
        Number(!metrics.testPaths),
        metrics.affected,
        metrics.findings + metrics.links,
      ],
      action: "review",
      generate: eligible
        ? [
            "rustbucket",
            "implement",
            "batch",
            index.project,
            c.file,
            "<NEW_DIR>",
            c.name,
          ]
        : null,
    };
  });
  candidates.sort((a, b) => {
    for (let i = 0; i < a.priority.length; i++)
      if (a.priority[i] !== b.priority[i]) return a.priority[i] - b.priority[i];
    return compare(a.file, b.file) || compare(a.name, b.name);
  });
  candidates.forEach((c, i) => {
    c.rank = i + 1;
  });
  return candidates;
}

function markdown(plan) {
  const { units, waves, candidates } = plan;
  return [
    "# Migration sequence",
    "",
    "**Review required.** Rank indicates static review effort. No runtime benefit or cutover is established.",
    "",
    "## Candidate priority",
    "",
    "| Rank | Wave | Unit | Source and export | Review gaps |",
    "| ---: | ---: | --- | --- | --- |",
    ...candidates.map(
      (c) =>
        "| " +
        c.rank +
        " | " +
        c.wave +
        " | " +
        c.unit +
        " | `" +
        literal(c.file) +
        "#" +
        literal(c.name) +
        "` | " +
        (c.gaps.join(", ") || "Review findings") +
        " |",
    ),
    ...(candidates.length
      ? []
      : ["", "No supported exports. Keep the original implementation."]),
    "",
    "## Dependency order",
    "",
    ...waves.map((wave, i) => "- Wave " + (i + 1) + " — " + wave.join(", ")),
    "",
    "## Verification and rollback",
    "",
    "For each selected unit, run original checks before patching. After each wave, run replacement checks for every affected component. Repeat original checks after rollback. Review every blocked finding before handoff.",
    "",
    ...units
      .filter((u) => u.verify)
      .map(
        (u) =>
          "- " +
          u.id +
          " — " +
          u.verify.affected +
          " affected components, " +
          u.verify.testPaths +
          " test hints, " +
          u.verify.missing +
          " missing check sets. See verify.checkOrder in plan.json.",
      ),
    "",
    "Rollback waves — " + plan.rollback.map((w) => w.join(", ")).join(" → "),
    "",
    "Stop at the first failure. Restore selected changes in reverse wave order, then check original outputs and source hashes. Treat these groups as indivisible during review and rollback.",
    ...units
      .filter((u) => u.members.length > 1)
      .map((u) => "- " + u.id + " — " + u.members.join(", ")),
    "",
  ].join("\n");
}

// pack.mjs adds exactly this launcher line to npm bin scripts. Hash the
// packaged representation in both layouts while retaining all source bytes.
function engineDigest(file) {
  const source = readFileSync(new URL(file, import.meta.url));
  const launcher = Buffer.from("#!/usr/bin/env node\n");
  if (
    file === "../implement/cli.mjs" &&
    !source.subarray(0, launcher.length).equals(launcher)
  )
    return digest(Buffer.concat([launcher, source]));
  return digest(source);
}

async function build(scopes, pin) {
  const { artifacts } = await replayScope(scopes, pin);
  const index = JSON.parse(artifacts.get("scope.json"));
  const order = schedule(index.components);
  const candidates = prioritize(index, order);
  const checks = index.components.map((c) => {
    const config = JSON.parse(artifacts.get(c.id + "/assessment.json"));
    return {
      id: c.id,
      problems: c.problems,
      tests: c.testFiles,
      assessed: c.assessed,
      audit: c.assessed
        ? ["rustbucket", "assess", "audit", join(scopes, c.id)]
        : null,
      commands: config.checks.map(({ stage, kind, command }) => ({
        stage,
        kind,
        argv: command.length ? command : null,
      })),
      findings: c.findings,
      links: c.links,
    };
  });
  const ranks = new Map();
  for (const c of candidates) if (!ranks.has(c.unit)) ranks.set(c.unit, c.rank);
  for (const wave of order.waves)
    wave.sort(
      (a, b) =>
        (ranks.get(a) ?? Infinity) - (ranks.get(b) ?? Infinity) ||
        compare(a, b),
    );
  const plan = {
    schema: "rustbucket/sequence-v1",
    reviewRequired: true,
    scopes,
    scopePin: pin,
    engine: Object.fromEntries(
      [
        "sequence.mjs",
        "rehearse.mjs",
        "probe.mjs",
        "../implement/cli.mjs",
        "../implement/lower.mjs",
        "../opportunity/scan.mjs",
        "../decision/protocol.mjs",
        "../implement/profile.mjs",
      ].map((f) => [f, engineDigest(f)]),
    ),
    project: index.project,
    checks,
    candidates,
    units: order.units,
    waves: order.waves,
    rollback: order.waves.toReversed().map((w) => w.toReversed()),
    verification: [
      {
        stage: "baseline",
        commands: "original",
        order: "checkOrder",
        require: [
          "review findings",
          "retain original tests",
          "record outputs and persisted state",
        ],
      },
      {
        stage: "wave",
        commands: "replacement",
        order: "checkOrder",
        require: [
          "verified native build",
          "native dispatch per export",
          "compare outputs and persisted state",
          "stop on first failure",
        ],
      },
      {
        stage: "restored",
        commands: "original",
        order: "checkOrder",
        require: [
          "reverse selected changes",
          "source hashes",
          "repeat baseline observations",
        ],
      },
    ],
    gates: [
      "review-boundaries-and-checks",
      "original-build-test",
      "verified-native-differential",
      "replacement-build-test-and-affected-consumers",
      "compare-observations-and-persistence",
      "reverse-patches",
      "original-build-test-and-restore-hashes",
    ],
  };
  const content = encode(plan),
    review = markdown(plan);
  assert.ok(
    Buffer.byteLength(content) <= 32 * 1024 * 1024 &&
      Buffer.byteLength(review) <= 4 * 1024 * 1024,
    "Plan evidence limit",
  );
  return {
    plan,
    index,
    content,
    review,
    result: {
      pin: digest(content),
      units: order.units.length,
      waves: order.waves.length,
      candidates: candidates.length,
      missingChecks: checks.filter((c) => !c.assessed).length,
    },
  };
}

export async function sequence(input, pin, out) {
  const scopes = realpathSync(input);
  const { plan, content, review, result } = await build(scopes, pin);
  const dir = destination(plan.project, out);
  destination(scopes, dir);
  mkdirSync(dir, { mode: 0o700 });
  for (const [file, data] of [
    ["plan.json", content],
    ["review.md", review],
  ])
    writeFileSync(join(dir, file), data, { flag: "wx", mode: 0o600 });
  return { status: "review-required", ...result };
}
export async function replay(input, pin) {
  const dir = realpathSync(input);
  assert.deepEqual(
    readdirSync(dir).sort(),
    ["plan.json", "review.md"],
    "Plan inventory drift",
  );
  const data = read(local(dir, "plan.json"), 32 * 1024 * 1024);
  assert.equal(digest(data), pin, "Plan pin mismatch");
  const { scopes, scopePin } = JSON.parse(data);
  const output = await build(scopes, scopePin);
  assert.equal(output.result.pin, pin, "Planning evidence changed");
  assert.ok(
    read(local(dir, "review.md")).equals(Buffer.from(output.review)),
    "Plan review changed",
  );
  return output;
}
export async function audit(input, pin) {
  const { result } = await replay(input, pin);
  return { status: "audited", ...result };
}
