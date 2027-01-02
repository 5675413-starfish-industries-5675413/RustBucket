import assert from "node:assert/strict";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
export function smoke(cwd, env, manifest) {
  const raw = (...args) =>
    execFileSync("rustbucket", args, {
      env,
      cwd,
      timeout: 30000,
      encoding: "utf8",
    });
  const run = (...args) => JSON.parse(raw(...args));
  const read = (file) => JSON.parse(readFileSync(join(cwd, file)));
  assert.equal(raw("--version").trim(), manifest.version);
  const doctor = run("doctor");
  assert.ok(doctor.ok);
  const legacy = Object.keys(manifest.bin).filter((x) => x !== "rustbucket");
  assert.equal(legacy.length, 10);
  for (const name of legacy) {
    const group = name.slice("rustbucket-".length);
    assert.ok(raw("help", group).startsWith("rustbucket " + group + " "));
  }
  const app = join(cwd, "original app");
  mkdirSync(app);
  mkdirSync(join(app, "src"));
  const save = (name, text) => writeFileSync(join(app, name), text);
  save(
    "src/index.ts",
    "export const strip = (value:string)=>value.trim();\nthrow Error('do not run');\n",
  );
  save(
    "package.json",
    JSON.stringify({
      main: "dist/cjs/index.js",
      scripts: { preinstall: "exit 99", build: "exit 90", test: "exit 91" },
    }),
  );
  save("package-lock.json", "{}");
  const init = run("init", "original app", "first review");
  assert.equal(init.candidates, 1);
  assert.deepEqual(init.problems, []);
  const cfg = read("first review/assessment.json");
  assert.deepEqual(cfg.entries, ["src/index.ts"]);
  assert.deepEqual(
    cfg.checks.map((x) => x.command),
    ["build", "build", "test", "test"].map((k) => ["npm", "run", k]),
  );
  const result = run("plan", "first review", init.pin, "checked app");
  assert.equal(result.status, "review-required");
  assert.ok(result.findings > 0);
  assert.ok(
    read("checked app/decisions.template.json").findings.every(
      (f) => f.action === "block",
    ),
  );
  const verified = run("assess", "audit", "checked app");
  assert.equal(verified.status, "audited");
  const compat = JSON.parse(
    execFileSync("rustbucket-assess", ["audit", "checked app"], {
      env,
      cwd,
      encoding: "utf8",
    }),
  );
  assert.deepEqual(verified, compat);
  assert.equal(
    run("implement", "inspect", "original app", "src/index.ts").candidates[0]
      .name,
    "strip",
  );
  const scope = run("scope", "original app", "component review");
  assert.equal(scope.assessments, 1);
  assert.equal(scope.candidates, 1);
  assert.equal(
    run("scope", "audit", "component review", scope.pin).status,
    "audited",
  );
  const sequence = run("sequence", "component review", scope.pin, "sequence");
  assert.equal(sequence.candidates, 1);
  assert.equal(
    run("sequence", "audit", "sequence", sequence.pin).status,
    "audited",
  );
  const checkout = join(import.meta.dirname, "../../distribution/cli/main.mjs");
  assert.equal(
    JSON.parse(
      execFileSync(
        process.execPath,
        [checkout, "sequence", "audit", "sequence", sequence.pin],
        { cwd, env, timeout: 30000 },
      ),
    ).status,
    "audited",
  );
  save("src/index.ts", "throw Error('changed')");
  assert.throws(
    () =>
      execFileSync("rustbucket", ["plan", "first review", init.pin, "stale"], {
        env,
        cwd,
        stdio: "pipe",
      }),
    (e) => e.status === 1 && e.stderr.toString().includes("Project changed"),
  );
  assert.ok(!existsSync(join(cwd, "stale")));
  return {
    version: manifest.version,
    groups: legacy.length,
    doctor: doctor.ok,
    findings: result.findings,
    candidates: init.candidates,
    driftRejected: true,
  };
}
export function reportSmoke(cwd, env, selector) {
  const read = (...args) =>
    execFileSync(
      "rustbucket",
      ["report", "strategy/run/evidence.json", selector.pin, ...args],
      { cwd, env, timeout: 30000, encoding: "utf8" },
    );
  const result = JSON.parse(read("--json"));
  assert.equal(result.jobs[0].selected, "original");
  assert.equal(result.restored, true);
  assert.ok(read().includes("Keep original"));
  return { restored: result.restored, recommendation: result.jobs[0].selected };
}
