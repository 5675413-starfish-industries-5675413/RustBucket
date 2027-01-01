import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
  existsSync,
  symlinkSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { initialize, plan } from "../../distribution/cli/onboard.mjs";
import { render } from "../../distribution/cli/report.mjs";
import { host, digest } from "../../distribution/implement/profile.mjs";
import {
  protocol,
  schedule,
  select,
  decide,
} from "../../distribution/implement/strategy.mjs";
const cli = resolve("distribution/cli/main.mjs");
const call = (...args) =>
  spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    timeout: 10000,
  });
const json = (f) => JSON.parse(readFileSync(f));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "rb-project-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const app = join(root, "application"),
    dir = join(root, "draft"),
    out = join(root, "report");
  mkdirSync(app);
  const file = (name, data) =>
    writeFileSync(
      join(app, name),
      typeof data === "string" ? data : JSON.stringify(data),
    );
  const pkg = {
    scripts: { build: "do not run", test: "exit 54" },
    main: "index.js",
  };
  file("package.json", pkg);
  file("package-lock.json", "{}");
  file(
    "index.ts",
    "export const clean=(item:string)=>item.trim();\nthrow Error('do not execute')",
  );
  return { root, app, file, dir, out, pkg };
}
test("help, doctor, legacy mapping and invalid group handling", () => {
  assert.equal(
    call("--version").stdout.trim(),
    json("distribution/package.json").version,
  );
  assert.ok(JSON.parse(call("doctor").stdout).ok);
  assert.match(call("-h").stdout, /init PROJECT/);
  assert.match(call("help", "adopt").stdout, /HTTP_STATUS/);
  for (const x of ["constructor", "__proto__", "../../evil", "--unknown"]) {
    const p = call(x);
    assert.equal(p.status, 1);
    assert.equal(p.stdout, "");
  }
});
test("plan works on a script-bearing project without executing anything", async (t) => {
  const { app, dir, out } = fixture(t);
  const info = await initialize(app, dir);
  assert.equal(info.candidates, 1);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.deepEqual(info.problems, []);
  const report = await plan(dir, info.pin, out);
  assert.equal(report.status, "review-required");
  assert.equal(json(join(out, "report.json")).sha256, report.assessment);
  assert.ok(
    json(join(out, "decisions.template.json")).findings.every(
      (x) => x.action === "block",
    ),
  );
  assert.equal(call("assess", "audit", out).status, 0);
  await assert.rejects(initialize(app, dir));
  await assert.rejects(plan(dir, info.pin, out));
});
test("split module layouts resolve only unique matches", async (t) => {
  const { app, file, pkg, dir } = fixture(t);
  mkdirSync(join(app, "src"));
  file("src/shared.ts", "export {}");
  file("src/shared.js", "export {}");
  file("src/other.ts", "export {}");
  file("package.json", {
    ...pkg,
    main: "dist/cjs/shared.js",
    module: "./dist/esm/other.js",
  });
  const x = await initialize(app, dir);
  assert.equal(x.unresolved, 1);
  assert.deepEqual(json(join(dir, "assessment.json")).entries, [
    "src/other.ts",
  ]);
});
test("conflicting locks, workspaces, manager mismatch and placeholders leave gaps", async (t) => {
  for (const change of [
    (x) => x.file("yarn.lock", ""),
    (x) => x.file("package.json", { ...x.pkg, workspaces: ["a"] }),
    (x) => x.file("package.json", { ...x.pkg, packageManager: "pnpm@10.28.0" }),
    (x) =>
      x.file("package.json", {
        ...x.pkg,
        scripts: { test: "echo Error: no test specified" },
      }),
  ]) {
    const ctx = fixture(t);
    change(ctx);
    const x = await initialize(ctx.app, ctx.dir);
    assert.ok(x.problems.length);
    await assert.rejects(plan(ctx.dir, x.pin, ctx.out), /Complete entries/);
    assert.ok(!existsSync(ctx.out));
  }
});
test("an explicit draft can complete missing commands without inventing a manager", async (t) => {
  const { app, file, pkg, dir, out } = fixture(t);
  file("package.json", { ...pkg, scripts: {} });
  const x = await initialize(app, dir);
  const path = join(dir, "assessment.json"),
    cfg = json(path);
  for (const c of cfg.checks) c.command = ["node", c.kind + ".mjs"];
  writeFileSync(path, JSON.stringify(cfg));
  assert.equal((await plan(dir, x.pin, out)).status, "review-required");
});
test("nested and linked output parents are refused before writing", async (t) => {
  const { root, app, dir } = fixture(t);
  symlinkSync(app, dir);
  for (const d of [app, dir])
    await assert.rejects(initialize(app, join(d, "nested")), /outside/);
  assert.ok(!existsSync(join(app, "nested")));
  symlinkSync(join(app, "index.ts"), join(app, "other.ts"));
  await initialize(app, join(root, "valid"));
  assert.ok(
    json(join(root, "valid/project.json")).skipped.includes("other.ts"),
  );
});
test("drift in source inventory, project, config or pin fails closed", async (t) => {
  for (const change of [
    (x) => x.file("index.ts", "changed"),
    (x) => x.file("extra.ts", ""),
    (x) => x.file("package-lock.json", "changed"),
    (x) => writeFileSync(join(x.dir, "project.json"), "{}"),
    (x) => {
      const path = join(x.dir, "assessment.json"),
        cfg = json(path);
      cfg.project = "..";
      writeFileSync(path, JSON.stringify(cfg));
    },
  ]) {
    const x = fixture(t),
      info = await initialize(x.app, x.dir);
    await assert.rejects(plan(x.dir, "9".repeat(64), x.out));
    change(x);
    await assert.rejects(plan(x.dir, info.pin, x.out));
    assert.ok(!existsSync(x.out));
  }
});
test("generated markdown encodes untrusted file names and excludes raw script bodies", async (t) => {
  const { file, app, dir } = fixture(t);
  file("<b>|link.ts", "export const strip=(x:string)=>x.trimEnd()");
  await initialize(app, dir);
  const md = readFileSync(join(dir, "README.md"), "utf8");
  assert.ok(md.includes("%3Cb%3E%7Clink.ts"));
  assert.ok(!md.includes("<b>") && !md.includes("exit 54"));
});
test("report checks the pinned receipt and keeps the original without costs", (t) => {
  const { out } = fixture(t);
  const spec = {
    id: "job",
    modes: ["original", "js"],
    horizon: 1000,
    setupNs: 5,
    inputs: { train: "b".repeat(64), validate: "c".repeat(64) },
  };
  const result = { persisted: digest("output") };
  const row = (slot) => ({
    slot,
    runtime: slot.mode,
    ns: slot.mode === "js" ? 5 : 10,
    native: 0,
    loads: 0,
    js: Number(slot.mode === "js"),
    power: "AC",
    output: digest(JSON.stringify(result)),
    result,
    trace:
      slot.mode === "js"
        ? [{ clean: { mode: "js", native: 0, js: 1, loads: 0 } }]
        : [],
  });
  const train = schedule(spec.modes, "train").map(row),
    validate = schedule(spec.modes, "validate").map(row),
    lock = select(spec, train),
    suite = { passed: 5, failed: 0 };
  const r = {
    schema: "rustbucket/workflow-v1",
    protocol,
    restored: true,
    power: "AC",
    machine: host(),
    tests: { original: suite, patched: suite, restored: suite },
    exports: ["clean"],
    jobs: [
      {
        spec,
        train,
        validate,
        lock,
        decision: decide(spec, train, validate, lock),
        routes: {},
        rollback: row({ mode: "rollback" }),
      },
    ],
  };
  const save = () => {
    const bytes = JSON.stringify(r);
    writeFileSync(out, bytes);
    return digest(bytes);
  };
  const pin = save();
  assert.match(render([out, pin]), /Keep original/);
  const j = render([out, pin, "--json"]).jobs[0];
  assert.equal(j.timingChoice, "js");
  assert.equal(j.selected, "original");
  assert.ok(j.blockers.includes("missing-costs"));
  assert.throws(() => render([out, pin, "--costs", "incomplete"]));
  r.restored = false;
  const wrong = save();
  assert.throws(() => render([out, pin]));
  assert.throws(() => render([out, wrong]));
});
