import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { digest, host } from "../../distribution/implement/profile.mjs";
import { power } from "../../distribution/decision/system.mjs";
import { environment, json, path, save } from "./sql.mjs";

const fixtures = {
  short:
    "select name, count(*) from accounts where active = true group by name order by name;",
  report: Array.from(
    { length: 120 },
    (_, i) =>
      "/* report " +
      i +
      " */ select a.id, SUM(b.amount) as total from accounts a left join orders b on a.id=b.owner where a.id > " +
      i +
      " group by a.id having count(*)>1 order by total desc;",
  ).join("\n"),
  unicode:
    "-- 新規\nSELECT '🌟' AS label,\n /* multi\n line */ a FROM data WHERE a IS NOT NULL ORDER\u00a0 BY a;",
  gap: "SELECT id FROM accounts ORDER" + " ".repeat(600000) + "BY id;",
};
const modes = ["original", "off", "lazy", "adaptive"];
const source = power(),
  machine = host();
const study = "study";
const dir = path(study);
const check = () => {
  assert.deepEqual(host(), machine);
  assert.equal(power(), source);
};
function launch(job, mode, index) {
  const trace = join(dir, index + ".trace");
  const env = environment(mode, trace);
  const cwd = path(mode === "original" ? "original" : "app");
  const file = join(dir, index + ".sql");
  const args = [
    "bin/sql-formatter-cli.cjs",
    join(dir, job + ".input"),
    "--output",
    file,
  ];
  const start = process.hrtime.bigint();
  const p = spawnSync(process.execPath, args, { cwd, env, timeout: 30000 });
  const ns = Number(process.hrtime.bigint() - start);
  assert.equal(p.status, 0, p.stderr.toString());
  assert.equal(p.stderr.length + p.stdout.length, 0);
  const sha = digest(readFileSync(file));
  const stats = existsSync(trace) ? json(study + "/" + index + ".trace") : null;
  if (mode === "lazy" || mode === "adaptive") {
    assert.ok(stats);
    for (const state of Object.values(stats))
      assert.ok(!state.unavailable && !state.disabled && state.mode === mode);
    assert.ok(
      stats.equalizeWhitespace.calls + stats.equalizeWhitespace.small > 0,
    );
    if (mode === "lazy") assert.ok(stats.equalizeWhitespace.calls > 0);
  } else assert.equal(stats, null);
  return { index, job, mode, ns, sha, stats };
}
function execute(restored) {
  const records = [];
  if (!restored) {
    mkdirSync(dir);
    for (const [key, s] of Object.entries(fixtures))
      writeFileSync(join(dir, key + ".input"), s);
    save("study/protocol.json", {
      machine,
      source,
      blocks: 20,
      modes,
      inputs: Object.fromEntries(
        Object.entries(fixtures).map(([k, v]) => [k, digest(v)]),
      ),
      profile: json("sql-pin.json").profile,
      gate: "median paired ratio <= 0.90 and >= 16 wins against both original and off",
    });
  }
  const expected = restored ? json("study/results.json").expected : {};
  for (let block = -1; block < (restored ? 0 : 20); block++) {
    check();
    const jobs = Object.keys(fixtures);
    for (let j = 0; j < jobs.length; j++) {
      const job = jobs[(j + block + 1) % jobs.length];
      for (let k = 0; k < (restored ? 1 : 4); k++) {
        const mode = restored
          ? "restored"
          : modes[([0, 1, 3, 2][k] + block + 1 + jobs.indexOf(job)) % 4];
        const record = launch(
          job,
          mode,
          (restored ? "rollback-" : "") + records.length,
        );
        expected[job] ??= record.sha;
        assert.equal(record.sha, expected[job]);
        records.push({ block, ...record });
      }
    }
  }
  check();
  save(restored ? "study/rollback.json" : "study/results.json", {
    expected,
    records,
  });
}
execute(process.argv[3] === "restored");
