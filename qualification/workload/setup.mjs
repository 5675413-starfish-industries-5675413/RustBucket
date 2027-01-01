import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { hash, sha } from "../../distribution/decision/protocol.mjs";
import { tests, call, cli, json, save } from "../implementation/common.mjs";
const root = resolve(process.argv[2]),
  stage = process.argv[3];
assert.ok(["apply", "rollback"].includes(stage));
const file = (f) => join(root, f);
const doc = readFileSync(file("short"), "utf8").trim();
for (const [key, cwd, pnpm] of [
  ["distance", join(doc, "app"), "10.28.0"],
  ["sql", file("sqlapp"), "11.9.0"],
]) {
  if (process.argv[4] && key !== process.argv[4]) continue;
  const env = {
    ...process.env,
    NODE_OPTIONS: "--no-experimental-strip-types",
    PATH:
      process.env[key === "distance" ? "DOC_BIN" : "SQL_BIN"] +
      ":" +
      process.env.PATH,
  };
  const run = (...args) =>
    execFileSync(
      "pnpm",
      key === "sql" ? ["--config.verify-deps-before-run=false", ...args] : args,
      { cwd, env, timeout: 240000, stdio: "inherit" },
    );
  assert.equal(
    execFileSync("pnpm", ["-v"], { cwd, env, encoding: "utf8" }).trim(),
    pnpm,
  );
  const { candidate } = json(file(key + ".json")),
    { verified } = json(file(key + "-check.json"));
  const args = [cwd, file(key), candidate];
  const model = json(file(key + "/candidate.json")),
    receipt = json(file(key + "/verified.json"));
  const source = () => sha(readFileSync(join(cwd, model.file)));
  const compiled = () => sha(readFileSync(join(cwd, receipt.module)));
  const report = file(key + "-" + stage + "-tests.json");
  if (source() !== model[stage === "apply" ? "after" : "before"])
    call(cli, stage, ...args, ...(stage === "apply" ? [verified] : []));
  assert.equal(source(), model[stage === "apply" ? "after" : "before"]);
  run("run", "build");
  assert.equal(
    source(),
    model[stage === "apply" ? "after" : "before"],
    "source drift after build",
  );
  assert.equal(compiled() === receipt.compiled, stage === "rollback");
  let result;
  if (key === "distance") {
    const original = json(file("baseline.json"));
    if (stage === "apply") {
      const p = json(file("distance-plan.json"));
      if (p.mode === "observe") {
        Object.assign(env, p.env, {
          RB_BATCH_MODE: "workload",
          RB_GENERATED_TRACE: file("suite.jsonl"),
        });
        env.NODE_OPTIONS += " " + p.nodeOptions.join(" ");
      }
    }
    run(
      "run",
      "test:full",
      "--reporter",
      "json",
      "--reporter-option",
      "output=" + report,
    );
    const r = json(report);
    const { passes, pending, failures } = r.stats;
    result = {
      passes,
      pending,
      failures,
      files: tests(cwd),
      titles: hash(
        [r.passes, r.pending].map((list) =>
          list.map((x) => x.fullTitle).sort(),
        ),
      ),
    };
    for (const k of Object.keys(result)) assert.equal(result[k], original[k]);
  } else {
    run("run", "test", "--runInBand", "--json", "--outputFile=" + report);
    const r = json(report),
      titles = (r) =>
        hash(
          r.testResults
            .flatMap((s) =>
              s.assertionResults.map((t) => [
                s.name.split("/test/").at(-1),
                t.fullName,
                t.status,
              ]),
            )
            .sort(),
        );
    assert.equal(titles(r), titles(json(file("sqlbase.json"))));
    assert.ok(
      r.success && r.snapshot.matched === 63 && r.numPassedTests === 5922,
    );
    result = {
      passes: r.numPassedTests,
      pending: r.numPendingTests,
      failures: r.numFailedTests,
      snapshots: r.snapshot.matched,
      titles: titles(r),
    };
  }
  assert.equal(
    source(),
    model[stage === "apply" ? "after" : "before"],
    "source drift after tests",
  );
  save(file(key + "-" + stage + ".json"), {
    ...result,
    source: source(),
    compiled: compiled(),
  });
}
