import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  symlinkSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  lower,
  rust,
  cases,
  rewrite,
} from "../../distribution/implement/lower.mjs";
import { analyze, arms, protocol, schedule, jobs } from "./protocol.mjs";
import { cli } from "./common.mjs";
const simple =
  'export function mask(s:string){return s.replace(/[&<>]/g,"($&)$$")}';
const mapping =
  'const map={"&":"&amp;","<":"&lt;",">":"&gt;"}; export function encode(x:string){return x.replace(/[&<>]/g,c=>map[c])}';
test("lower independent exports, deterministic cases and exact reverse edits", async () => {
  const text = "// 🎉\r\n" + mapping + "\r\n" + simple;
  const models = await lower(text, ["mask", "encode"]);
  const patched = rewrite(text, models);
  assert.equal(rewrite(patched, models, true), text);
  assert.equal(patched.split("\n").length, text.split("\n").length);
  const vectors = cases(models[0]);
  assert.deepEqual(vectors, cases(models[0]));
  for (const { input, expected } of vectors)
    assert.equal(expected.text, input.text.replace(/[&<>]/g, "($&)$$"));
  for (const { input, expected } of cases(models[1]))
    assert.equal(
      expected.text,
      input.text.replace(
        /[&<>]/g,
        (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c],
      ),
    );
});
test("replacement text cannot inject Rust syntax", async () => {
  const [m] = await lower(simple.replace("($&)$$", "} ; panic!(); //"), [
    "mask",
  ]);
  assert.doesNotMatch(rust(m), /panic/);
  assert.ok(rust(m).includes("\\u{7d}"));
});
test("reject unrecognized regex behavior, callbacks and side effects", async () => {
  for (const source of [
    ...["[a-z]", "[^a]", "[a]|[b]", "[\\d]", "[a]+", "a", "[é]"].map((r) =>
      simple.replace("[&<>]", r),
    ),
    simple.replace("/g", "/gi"),
    simple.replace("/g", "/"),
    simple.replace("($&)$$", "$1"),
    simple.replace("return", "console.log(s);return"),
    simple.replace("s.replace", "x.replace"),
    simple.replace("s:string", "s:any"),
    simple.replace("function", "async function"),
    simple.replace("s:string", "s:string,t:number"),
    simple + simple,
    simple + "const globalThis={};",
  ])
    await assert.rejects(lower(source, ["mask"]));
});
test("private map must be complete and free of other references", async () => {
  for (const source of [
    mapping + 'map["<"]="";',
    mapping.replace("const", "let"),
    mapping.replace("map[c]", "map[x]"),
    mapping.replace('"<":"&lt;",', ""),
    mapping.replace('"<":"&lt;"', '"<":foo()'),
    mapping.replace("c=>", "async c=>"),
  ])
    await assert.rejects(lower(source, ["encode"]));
});
test("require a single named direct export and a fresh source", async () => {
  for (const names of [[], ["missing"], ["mask", "mask"], ["../mask"]])
    await assert.rejects(lower(simple, names));
  const next = rewrite(simple, await lower(simple, ["mask"]));
  await assert.rejects(lower(next, ["mask"]));
});
test("CLI denies symlinks, traversal, missing verification, wrong pins, drift, and duplicate output", () => {
  const root = mkdtempSync(join(tmpdir(), "rb-impl-")),
    app = join(root, "app");
  mkdirSync(app);
  const source = join(app, "a.ts"),
    out = join(root, "new");
  writeFileSync(source, simple);
  symlinkSync(source, join(app, "link.ts"));
  const command = (...args) =>
    spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  const generate = (file) => command("generate", app, file, out, "mask");
  writeFileSync(join(app, "plain.js"), simple);
  writeFileSync(join(app, "plain.d.ts"), simple);
  for (const f of ["link.ts", "../a.ts", "plain.js", "plain.d.ts"])
    assert.equal(generate(f).status, 1);
  const created = generate("a.ts");
  assert.equal(created.status, 0, created.stderr);
  const { candidate } = JSON.parse(created.stdout);
  assert.equal(generate("a.ts").status, 1);
  assert.equal(command("apply", app, out, candidate, "missing").status, 1);
  assert.equal(command("rollback", app, out, candidate).status, 1);
  assert.equal(readFileSync(source, "utf8"), simple);
  const meta = JSON.parse(readFileSync(join(out, "candidate.json")));
  const patched = rewrite(simple, meta.models);
  writeFileSync(source, patched + "//user");
  assert.equal(command("rollback", app, out, candidate).status, 1);
  assert.equal(readFileSync(source, "utf8"), patched + "//user");
  writeFileSync(source, patched);
  assert.equal(command("rollback", app, out, "bad").status, 1);
  assert.equal(command("rollback", app, out, candidate).status, 0);
  assert.equal(readFileSync(source, "utf8"), simple);
});
test("each workload balances four positions and directed adjacent pairs", () => {
  for (const job of jobs) {
    const counts = {};
    for (let b = 0; b < 12; b++) {
      const order = schedule()
        .filter((x) => x.job === job && x.block === b)
        .map((x) => x.arm);
      assert.deepEqual(order.toSorted(), arms.toSorted());
      order.forEach((a, i) => {
        const k = a + i;
        counts[k] = (counts[k] ?? 0) + 1;
        if (i) {
          const p = order[i - 1] + ":" + a;
          counts[p] = (counts[p] ?? 0) + 1;
        }
      });
    }
    assert.equal(Object.keys(counts).length, 28);
    assert.ok(Object.values(counts).every((n) => n === 3));
  }
});
function sample() {
  return schedule().map((slot) => ({
    slot,
    before: "AC",
    after: "AC",
    ns: 100000,
    start: 0,
    end: 2,
    status: slot.job === "typo" ? 1 : 0,
    stdout: "a".repeat(64),
    stderr: "b".repeat(64),
    render:
      slot.job === "typo"
        ? null
        : {
            digest: "c".repeat(64),
            lastmod: 1,
            files: 300,
            pages: protocol.pages[slot.job],
          },
    trace:
      slot.arm === "generated"
        ? Array.from({ length: 2 }, () => ({
            escapeHtml: { calls: 5, fallback: 0 },
            escapeRegExp: { calls: 2, fallback: 0 },
          }))
        : slot.arm === "scorer"
          ? [{ owner: "rust", batches: 4, fallback: 0 }]
          : [],
  }));
}
test("application gate demands repeatable benefit on all jobs with no tail regression", () => {
  const run = sample(),
    meta = { protocol, power: "AC" };
  assert.equal(analyze(meta, run).decision, "retain-typescript");
  for (const r of run) if (r.slot.arm === "generated") r.ns = 70000;
  assert.deepEqual(analyze(meta, run).pilot, ["generated"]);
  run.find((t) => t.slot.arm === "generated" && t.slot.block === 1).ns = 120000;
  assert.deepEqual(analyze(meta, run).pilot, []);
});
test("reject reordered, missing, corrupt, power-drift and fallback trials", () => {
  const check = (r) => analyze({ protocol, power: "AC" }, r);
  assert.throws(() => check(sample().slice(1)));
  assert.throws(() => check(sample().reverse()));
  for (const patch of [
    { after: "Battery" },
    { ns: 0 },
    { trace: [] },
    { stdout: "b".repeat(64) },
    { status: 9 },
  ]) {
    const logs = sample();
    Object.assign(
      logs.find((t) => t.slot.arm === "generated"),
      patch,
    );
    assert.throws(() => check(logs));
  }
  const logs = sample();
  logs.find((t) => t.slot.arm === "generated").trace[0].escapeHtml.fallback = 1;
  assert.throws(() => check(logs));
});
