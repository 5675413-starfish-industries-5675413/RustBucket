import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { digest } from "../../distribution/implement/profile.mjs";
const root = resolve(process.argv[2]);
const cli = resolve(process.argv[3] || "distribution/implement/cli.mjs");
const costs = resolve("examples/migration/economics/costs.json");
const sha = (f) => digest(readFileSync(f));
const json = (f) => JSON.parse(readFileSync(f));
const call = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [cli, ...args], { timeout: 30000 }),
  );
for (const key of ["sql", "typedoc"]) {
  const adapter = await import("../strategy/" + key + ".mjs");
  const out = join(root, "usage-" + key);
  mkdirSync(out);
  const dir = join(out, "session");
  const receipt = join(root, key, "evidence.json"),
    pin = json(join(root, key + ".json")).pin;
  const report = json(receipt);
  const { pin: session } = call(
    "capture-start",
    dir,
    receipt,
    pin,
    "--opt-in-rehearsal",
  );
  const runs = [];
  for (const j of report.jobs) {
    const id = j.spec.id;
    const fixture =
      key === "sql"
        ? { entry: join(root, key, "mysql1.sql") }
        : {
            entry: join(
              root,
              key,
              id + "1",
              id === "repair" ? "main.ts" : "includeTagMultipleRegions.ts",
            ),
            missing: id === "repair" ? 40 : 0,
          };
    const cwd = join(root, key === "sql" ? "sqlbase" : "base");
    for (let i = 0; i < { repair: 1, includes: 2, mysql: 3 }[id]; i++) {
      const dest = join(out, id + i + ".out");
      const start = Date.now();
      const proc = spawnSync(
        process.execPath,
        [
          cli,
          "capture-run",
          dir,
          session,
          id,
          "--",
          process.execPath,
          ...(key === "sql" ? [] : ["--no-experimental-strip-types"]),
          ...adapter.command({ fixture, cwd, dest }),
        ],
        { cwd, encoding: "utf8", timeout: 90000 },
      );
      const end = Date.now();
      assert.equal(proc.status, 0, proc.stderr);
      const result = adapter.inspect({
        fixture,
        dest,
        start,
        end,
        stdout: proc.stdout,
        stderr: proc.stderr,
      });
      assert.deepEqual(result, j.validate[0].result);
      runs.push({ id, i, result, start, end });
    }
  }
  const end = call("capture-stop", dir, session);
  const args = [
    receipt,
    pin,
    join(dir, "capture.json"),
    end.pin,
    costs,
    sha(costs),
  ];
  const reportFile = join(out, "economics.json");
  const result = call("economics", ...args);
  writeFileSync(reportFile, JSON.stringify(result) + "\n", { flag: "wx" });
  assert.ok(
    call("audit-economics", reportFile, sha(reportFile), ...args).verified,
  );
  for (const job of result.jobs) {
    assert.equal(job.observed.ok, runs.filter((r) => r.id === job.job).length);
    assert.equal(job.observed.failed, 0);
    assert.equal(job.selected, "original");
    assert.ok(
      job.blockers.includes("rehearsal") &&
        job.blockers.includes("uncontrolled"),
    );
  }
  const summary = {
    key,
    receipt: pin,
    session,
    capture: end.pin,
    costs: sha(costs),
    economics: sha(reportFile),
    runs,
  };
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary) + "\n", {
    flag: "wx",
  });
  console.log(
    key,
    JSON.stringify(
      result.jobs.map((j) => [j.job, j.observed.ok, j.selected, j.blockers]),
    ),
  );
}
