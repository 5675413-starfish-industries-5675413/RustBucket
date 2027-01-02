import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { scope } from "../../distribution/cli/repository.mjs";
import {
  sequence,
  audit,
  schedule,
  prioritize,
} from "../../distribution/cli/sequence.mjs";
import { rehearse, unwind } from "../../distribution/cli/rehearse.mjs";
import { digest } from "../../distribution/implement/profile.mjs";

const read = (f) => JSON.parse(readFileSync(f));
function project(t) {
  const root = mkdtempSync(join(tmpdir(), "rb-wave-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "app"),
    scopes = join(root, "s"),
    out = join(root, "plan");
  function put(name, text) {
    const file = join(app, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  put(
    "package.json",
    JSON.stringify({ scripts: { build: "exit 2", test: "exit 3" } }),
  );
  put("package-lock.json", "{}");
  put(
    "core/left.ts",
    "export const left=(s:string)=>s.trimStart();throw Error('must not run')",
  );
  put(
    "logic/right.ts",
    'import "../core/left.ts";export const right=(s:string)=>s.trimEnd();',
  );
  put("ui/index.ts", 'import "../logic/right";');
  put("tests/ui.test.mjs", 'import "../ui/index.ts";');
  async function generate() {
    const input = await scope(app, scopes);
    const result = await sequence(scopes, input.pin, out);
    return { input, result, plan: read(join(out, "plan.json")) };
  }
  return { generate, app, root, out, scopes, put };
}
test("rank is distinct from dependency order and all indirect test consumers are scheduled", async (t) => {
  const { generate, out } = project(t);
  const { plan, result } = await generate();
  assert.deepEqual(
    plan.candidates.map((c) => [c.name, c.wave, c.rank]),
    [
      ["right", 2, 1],
      ["left", 1, 2],
    ],
  );
  assert.equal(plan.waves.length, 4);
  assert.deepEqual(plan.rollback.flat(), plan.waves.flat().reverse());
  const unit = plan.units.find((u) => u.id === plan.candidates[1].unit);
  assert.equal(unit.verify.testPaths, 1);
  assert.equal(unit.verify.affected, 4);
  const checks = unit.verify.checkOrder.map((id) =>
    plan.checks.find((c) => c.id === id),
  );
  assert.deepEqual(checks.at(-1).tests, ["tests/ui.test.mjs"]);
  assert.deepEqual(
    checks[0].commands.map((c) => c.argv.at(-1)),
    ["build", "build", "test", "test"],
  );
  assert.deepEqual(
    plan.verification.map((c) => c.commands),
    ["original", "replacement", "original"],
  );
  assert.equal((await audit(out, result.pin)).status, "audited");
  const independent = JSON.parse(
    execFileSync("python3", [
      "qualification/cli/verify-sequence.py",
      out,
      result.pin,
    ]),
  );
  assert.equal(independent.status, "verified");
  assert.equal(independent.waves, 4);
});
test("split cycles condense into one rollback unit and diamond dependencies are counted once", () => {
  const components = [
    ["a", ["b"]],
    ["b", ["a"]],
    ["c", ["a"]],
    ["d", ["b"]],
    ["e", ["c", "d"]],
  ].map(([id, dependencies]) => ({
    id,
    dependencies,
    testFiles: [],
    assessed: true,
    links: 0,
    findings: 0,
  }));
  const s = schedule(components);
  assert.deepEqual(
    s.waves.map((w) => w.length),
    [1, 2, 1],
  );
  assert.equal(s.owner.get("a"), s.owner.get("b"));
  prioritize(
    { components, candidates: [{ file: "a.ts", component: "a", name: "x" }] },
    s,
  );
  assert.equal(s.owner.get("a").verify.affected, 5);
  assert.equal(new Set(s.owner.get("a").verify.checkOrder).size, 5);
});
test("deep component graphs use iterative traversal", () => {
  const nodes = Array.from({ length: 12000 }, (_, i) => ({
    id: String(i),
    dependencies: i ? [String(i - 1)] : [],
  }));
  const result = schedule(nodes);
  assert.equal(result.waves.length, 12000);
  assert.equal(result.owner.get("11999").wave, 12000);
});
test("missing checks and test-only exports are recorded without authorizing a patch", async (t) => {
  const { put, generate } = project(t);
  put("package.json", "{}");
  put("tests/fixture.ts", "export const clean=(s:string)=>s.trim()");
  const { plan, result } = await generate();
  assert.ok(result.missingChecks > 0);
  assert.ok(
    plan.checks.every(
      (c) => !c.audit && c.commands.every((x) => x.argv === null),
    ),
  );
  assert.ok(
    plan.candidates.every((c) => c.gaps.includes("missing-owner-checks")),
  );
  assert.ok(plan.candidates.at(-1).gaps.includes("test-source"));
});
test("unchanged evidence reproduces deterministically and outputs must be new and external", async (t) => {
  const { generate, scopes, app, out, root } = project(t);
  const { input, result } = await generate();
  assert.equal(
    (await sequence(scopes, input.pin, join(root, "again"))).pin,
    result.pin,
  );
  await assert.rejects(sequence(scopes, input.pin, out), /EEXIST/);
  for (const target of [app, scopes])
    await assert.rejects(
      sequence(scopes, input.pin, join(target, "bad")),
      /outside/,
    );
  await assert.rejects(
    sequence(scopes, "f".repeat(64), join(root, "bad")),
    /pin mismatch/,
  );
  assert.ok(!existsSync(join(root, "bad")));
});
test("changed review text, inventory, pins and live project are rejected", async (t) => {
  const { generate, out, put } = project(t);
  const {
    result: { pin },
  } = await generate();
  const file = join(out, "review.md"),
    before = readFileSync(file);
  await assert.rejects(audit(out, "0".repeat(64)), /pin mismatch/);
  writeFileSync(file, "forged");
  await assert.rejects(audit(out, pin), /review changed/);
  writeFileSync(file, before);
  symlinkSync(file, join(out, "extra"));
  await assert.rejects(audit(out, pin), /inventory drift/);
  rmSync(join(out, "extra"));
  put("extra.js", "export {}");
  await assert.rejects(audit(out, pin), /changed/);
});
test("a changed plan cannot be trusted even with a new self-computed hash", async (t) => {
  const { generate, out } = project(t);
  const { plan } = await generate();
  plan.waves.reverse();
  const data = JSON.stringify(plan);
  writeFileSync(join(out, "plan.json"), data);
  await assert.rejects(audit(out, digest(data)), /Planning evidence changed/);
});
test("rehearsal requires a pinned bundle for the audited sequence before copying anything", async (t) => {
  const { generate, out, root } = project(t);
  const {
    result: { pin },
  } = await generate();
  const file = join(root, "bundle.json"),
    target = join(root, "run");
  const bytes = JSON.stringify({ plan: "other" });
  writeFileSync(file, bytes);
  await assert.rejects(
    rehearse(out, pin, file, pin, target),
    /Input pin mismatch/,
  );
  await assert.rejects(
    rehearse(out, pin, file, digest(bytes), target),
    /Wrong sequence/,
  );
  assert.ok(!existsSync(target));
});
test("a rollback conflict preserves the unknown edit and still restores the remaining owned changes", () => {
  const attempts = ["a", "b", "c", "d"].map((file) => ({
    file,
    before: "original",
    after: "owned",
  }));
  const state = { a: "owned", b: "edited", c: "owned", d: "original" };
  const calls = [];
  const result = unwind(
    attempts,
    (p) => state[p.file],
    (p) => {
      calls.push(p.file);
      state[p.file] = "original";
    },
  );
  assert.deepEqual(calls, ["c", "a"]);
  assert.deepEqual(result, { restored: ["d", "c", "a"], conflicts: ["b"] });
  assert.equal(state.b, "edited");
});
