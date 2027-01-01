// Rehearse the packaged entry point against disposable G6.16 projects.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
const [apps, raw, dest] = process.argv.slice(2).map((f) => resolve(f));
const run = (...args) =>
  execFileSync("rustbucket", args, {
    timeout: 60000,
    encoding: "utf8",
    stdio: "pipe",
  });
const parse = (...args) => JSON.parse(run(...args));
const load = (f) => JSON.parse(readFileSync(f));
const save = (name, data) =>
  writeFileSync(join(dest, name), data, { flag: "wx", mode: 0o600 });
mkdirSync(dest, { mode: 0o700 });
const result = { doctor: parse("doctor", "--native"), projects: {} };
assert.ok(result.doctor.ok);
for (const name of ["sql", "typedoc"]) {
  const sql = name === "sql";
  const source = join(apps, sql ? "sqlbase" : "base/src/lib");
  const init = join(dest, name + "-init"),
    plan = join(dest, name + "-plan");
  if (!sql)
    assert.throws(
      () => run("init", join(apps, "base"), init),
      (err) => err.stderr.includes("Inventory exceeds assessment limits"),
    );
  const first = parse("init", source, init);
  const project = load(join(init, "project.json"));
  assert.equal(first.candidates, 2);
  assert.deepEqual(
    project.boundaries.map((c) => c.name).sort(),
    sql ? ["equalizeWhitespace", "isMultiline"] : ["dedent", "editDistance"],
  );
  const summary = {
    ...first,
    boundaries: project.boundaries,
    uninspectedPaths: project.uninspected,
  };
  if (sql) {
    assert.equal(first.manager, "pnpm");
    summary.plan = parse("plan", init, first.pin, plan);
    assert.equal(parse("assess", "audit", plan).status, "audited");
    assert.ok(
      load(join(plan, "decisions.template.json")).findings.every(
        (f) => f.action === "block",
      ),
    );
  } else {
    assert.equal(first.manager, null);
    assert.throws(
      () => run("plan", init, first.pin, plan),
      (err) => err.stderr.includes("Complete entries"),
    );
    assert.ok(!existsSync(plan));
    summary.incompleteBlocked = true;
  }
  const usage = join(raw, "usage-" + name);
  const pins = load(join(usage, "summary.json"));
  const evidence = join(raw, name, "evidence.json");
  const args = [
    "report",
    evidence,
    pins.receipt,
    "--costs",
    join(usage, "session/capture.json"),
    pins.capture,
    join(raw, "costs.json"),
    pins.costs,
  ];
  const rendered = parse(...args, "--json"),
    markdown = run(...args);
  const previous = load(join(usage, "economics.json"));
  assert.equal(rendered.jobs.length, previous.jobs.length);
  for (const [i, j] of rendered.jobs.entries()) {
    const old = previous.jobs[i];
    assert.equal(j.selected, old.selected);
    assert.equal(j.timingChoice, old.candidate);
    assert.deepEqual(j.blockers, old.blockers);
    assert.deepEqual(j.comparison, old.options[j.timingChoice] ?? null);
    assert.ok(markdown.includes("| " + j.job + " |"));
  }
  for (const n of [2, 5, 7])
    assert.throws(
      () => run(...args.with(n, "0".repeat(64))),
      (err) => err.status === 1 && err.stdout.length === 0,
    );
  assert.ok(!markdown.includes("/Users/") && !markdown.includes("/private/"));
  save(name + ".md", markdown + "\n");
  save(name + ".json", JSON.stringify(rendered, null, 2) + "\n");
  result.projects[name] = {
    ...summary,
    jobs: rendered.jobs.map((j) => [j.job, j.timingChoice, j.selected]),
    invalidPins: 3,
  };
}
save("results.json", JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result));
