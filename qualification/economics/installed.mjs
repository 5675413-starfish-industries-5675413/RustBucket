import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

export function verifyEconomics(cwd, env, selector) {
  const path = (...args) => join(cwd, ...args);
  const call = (...args) =>
    execFileSync("rustbucket-implement", args, {
      cwd,
      env,
      encoding: "utf8",
      timeout: 30000,
    });
  const run = (...args) => JSON.parse(call(...args));
  const hash = (f) =>
    createHash("sha256").update(readFileSync(f)).digest("hex");
  const evidence = path("strategy/run/evidence.json"),
    dir = path("capture"),
    cost = path(
      "node_modules/@rustbucket/migration/examples/migration/economics/costs.json",
    );
  assert.equal(hash(evidence), selector.pin);
  const { pin } = run(
    "capture-start",
    dir,
    evidence,
    selector.pin,
    "--opt-in-rehearsal",
  );
  const dest = path("result.txt");
  assert.equal(
    call(
      "capture-run",
      dir,
      pin,
      "trim",
      "--",
      process.execPath,
      path("strategy/base/run.mjs"),
      "  demo  ",
      dest,
    ),
    "",
  );
  assert.equal(readFileSync(dest, "utf8"), "demo");
  const end = run("capture-stop", dir, pin);
  const args = [
    evidence,
    selector.pin,
    join(dir, "capture.json"),
    end.pin,
    cost,
    hash(cost),
  ];
  const report = path("economics.json");
  writeFileSync(report, call("economics", ...args), { flag: "wx" });
  const job = JSON.parse(readFileSync(report)).jobs[0];
  assert.equal(job.selected, "original");
  assert.equal(job.observed.ok, 1);
  assert.ok(job.blockers.includes("rehearsal"));
  const audit = run("audit-economics", report, hash(report), ...args);
  assert.ok(audit.verified);
  return {
    pin: hash(report),
    verified: audit.verified,
    selected: job.selected,
    blockers: job.blockers,
  };
}
