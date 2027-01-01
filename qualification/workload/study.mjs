import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { fixtures } from "../batch/measure.mjs";
import { hash, sha } from "../../distribution/decision/protocol.mjs";
import { power } from "../../distribution/decision/system.mjs";
import { host } from "../../distribution/implement/profile.mjs";
import { call, cli, json, save, rows } from "../implementation/common.mjs";
import {
  jobs,
  schedule,
  protocol,
  check,
  sameResult,
  analyze,
} from "./protocol.mjs";
const root = resolve(process.argv[2]),
  d = (f) => join(root, f),
  stage = process.argv[3];
const td = readFileSync(d("short"), "utf8").trim(),
  folder = join(
    td,
    stage === "train"
      ? "training"
      : stage === "repeat-sql"
        ? "repeat-sql"
        : "study",
  ),
  f = (n) => join(folder, n);
function inputs(train) {
  const base = fixtures(td);
  const hashes = {};
  for (const [job, n] of Object.entries(jobs)) {
    const put = (name, data) => {
      writeFileSync(f(name), data, { flag: "wx" });
      hashes[name] = sha(data);
    };
    if (n === null) {
      const query =
        "select a.name, sum(b.price) as total from users a left join invoices b on a.id=b.owner group by a.name order by total desc;";
      put(
        job + ".sql",
        job === "short"
          ? "SELECT name FROM users WHERE id=7;"
          : Array.from(
              { length: 120 },
              (_, i) => "/* invoice " + i + " */ " + query,
            ).join("\n"),
      );
      continue;
    }
    mkdirSync(f(job));
    const original = base["clean/reference.md"];
    let i = 0;
    const md = original.replace(/\(\.\/reference.md#([^)]+)\)/g, (_, slug) => {
      const index = i++;
      const wrong = index < n;
      const target = wrong
        ? job === "mixed" && index % 4 === 0
          ? "qqq" + index
          : slug.slice(0, -1) + (train ? "x" : "z")
        : slug;
      return "(./reference.md#" + target + ")";
    });
    assert.equal(i, 96);
    put(
      job + "/reference.md",
      md + (train ? "\nTraining document.\n" : "\nValidation document.\n"),
    );
    for (const name of ["main.ts", "tsconfig.json"])
      put(job + "/" + name, base["clean/" + name]);
  }
  return hashes;
}
function render(dir, start, end) {
  const files = {};
  let stamp = null,
    pages = 0,
    tags = 0;
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (f.isDirectory()) continue;
    assert.ok(f.isFile());
    const path = join(f.parentPath, f.name),
      name = path.slice(dir.length + 1);
    const bytes = readFileSync(path);
    if (name.endsWith(".html")) pages++;
    if (name !== "sitemap.xml") files[name] = sha(bytes);
    else
      files[name] = sha(
        bytes.toString().replace(/<lastmod>([^<]+)<\/lastmod>/g, (_, s) => {
          const ms = Date.parse(s);
          assert.equal(new Date(ms).toISOString(), s);
          assert.ok(ms >= start && ms <= end);
          stamp ??= ms;
          assert.equal(stamp, ms);
          tags++;
          return "<lastmod>TIME</lastmod>";
        }),
      );
  }
  assert.equal(pages, 4);
  assert.equal(tags, pages);
  assert.ok(files["documents/reference.html"]);
  return {
    stamp,
    pages,
    files: Object.keys(files).length,
    digest: hash(
      Object.keys(files)
        .sort()
        .map((k) => [k, files[k]]),
    ),
  };
}
function launch(slot, id, plan) {
  const { job, arm } = slot,
    sql = jobs[job] === null,
    key = sql ? "sql" : "distance";
  const mode = ["planned", "observe"].includes(arm) ? plan.mode : arm;
  const original = mode === "original";
  const cwd = sql
    ? d(original ? "sqlbase" : "sqlapp")
    : join(td, original ? "base" : "app");
  const env = { ...process.env };
  for (const k of Object.keys(env))
    if (
      k.startsWith("RB_") ||
      [
        "NODE_PATH",
        "NODE_OPTIONS",
        "NODE_COMPILE_CACHE",
        "NODE_V8_COVERAGE",
      ].includes(k)
    )
      delete env[k];
  const options = sql ? [] : ["--no-experimental-strip-types"];
  const trace = f(id + ".trace");
  const dest = f("out-" + id);
  assert.ok(!existsSync(dest) && !existsSync(trace));
  if (["planned", "observe"].includes(arm)) {
    Object.assign(env, plan.env);
    options.push(...plan.nodeOptions);
  } else if (!["original", "rollback", "off"].includes(mode)) {
    Object.assign(env, {
      RB_BATCH_MODE: mode,
      RB_CANDIDATE_PIN: json(d(key + ".json")).candidate,
      RB_VERIFIED_PIN: json(d(key + "-check.json")).verified,
      RB_PROFILE_FILE: d(key + "-profile.json"),
      RB_PROFILE_PIN: json(d(key + "-pin.json")).profile,
    });
    options.push("--import=" + pathToFileURL(d(key + "/route.mjs")));
  }
  const preload = options.some((s) => s.startsWith("--import"));
  if (preload) env.RB_GENERATED_TRACE = trace;
  else assert.ok(!Object.keys(env).some((k) => k.startsWith("RB_")));
  if (options.length) env.NODE_OPTIONS = options.join(" ");
  const config = f(job + "/tsconfig.json");
  const args = sql
    ? ["bin/sql-formatter-cli.cjs", f(job + ".sql"), "--output", dest]
    : [
        "bin/typedoc",
        "--tsconfig",
        config,
        "--entryPoints",
        f(job + "/main.ts"),
        "--out",
        dest,
      ];
  const before = power(),
    start = Date.now(),
    clock = process.hrtime.bigint();
  const p = spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 60000,
    maxBuffer: 4194304,
  });
  const ns = Number(process.hrtime.bigint() - clock),
    end = Date.now(),
    after = power();
  assert.equal(p.status, 0, p.stderr?.slice(0, 300) ?? p.error);
  assert.equal(
    (p.stderr.match(/anchor does not exist/g) ?? []).length,
    jobs[job] ?? 0,
  );
  const record = {
    slot,
    mode,
    preload,
    ns,
    start,
    end,
    before,
    after,
    status: p.status,
    trace: rows(trace),
  };
  for (const stream of ["stdout", "stderr"]) {
    const normalized = p[stream]
      .replaceAll(dest, "OUTPUT")
      .replaceAll(config, "CONFIG")
      .replace(/^(\[debug\].*?)\d+ms/gm, "$1TIME");
    writeFileSync(f(id + "." + stream), normalized, { flag: "wx" });
    record[stream] = sha(normalized);
  }
  if (sql) record.output = sha(readFileSync(dest));
  else record.render = render(dest, start, end);
  save(f(id + ".json"), record);
  return record;
}
function compact(plan) {
  const { nodeOptions, env, ...meta } = plan;
  return {
    ...meta,
    preloads: nodeOptions.length,
    variables: Object.keys(env).sort(),
  };
}
function train() {
  const initial = json(d("distance-plan.json"));
  const sql = json(d("sql-plan.json"));
  assert.equal(sql.mode, "original");
  assert.equal(initial.mode, "observe");
  mkdirSync(folder);
  const training = inputs(true),
    plans = {};
  for (const [job, n] of Object.entries(jobs)) {
    if (n === null) {
      plans[job] = sql;
      continue;
    }
    const r = launch(
      { job, arm: "observe", block: -2 },
      "train-" + job,
      initial,
    );
    assert.ok(
      r.trace.length === 2 && r.trace.every((x) => x.editDistance.native === 0),
    );
    const trace = f("train-" + job + ".trace");
    plans[job] = call(
      cli,
      "plan-route",
      d("distance"),
      initial.candidate,
      initial.verified,
      d("distance-profile.json"),
      initial.profile,
      trace,
      sha(readFileSync(trace)),
    );
  }
  save(d("plans.json"), plans);
  save(f("training.json"), training);
  console.log(
    Object.fromEntries(Object.entries(plans).map(([k, v]) => [k, v.mode])),
  );
}
if (stage === "train") train();
else if (stage === "run" || stage === "repeat-sql") {
  mkdirSync(folder);
  const plans = json(d("plans.json"));
  const meta = {
    source: power(),
    machine: host(),
    protocol,
    fixtures: inputs(false),
    plans: Object.fromEntries(
      Object.entries(plans).map(([job, p]) => [job, compact(p)]),
    ),
  };
  if (stage === "repeat-sql")
    assert.deepEqual(meta, json(join(td, "study/meta.json")));
  save(f("meta.json"), meta);
  const records = [],
    reference = {};
  for (const [i, slot] of schedule().entries()) {
    const r =
      stage === "repeat-sql" && jobs[slot.job] !== null
        ? json(join(td, "study", i + ".json"))
        : launch(slot, String(i), plans[slot.job]);
    check(r, slot, meta);
    reference[slot.job] ??= sameResult(r);
    assert.deepEqual(sameResult(r), reference[slot.job]);
    records.push(r);
    if (i % 30 === 29) console.log("completed", i + 1);
  }
  save(f("report.json"), analyze(meta, records));
} else if (stage === "rollback") {
  for (const job of Object.keys(jobs)) {
    const r = launch({ job, arm: "rollback", block: -3 }, "rollback-" + job);
    const original = schedule().findIndex(
      (s) => s.job === job && s.arm === "original",
    );
    assert.deepEqual(sameResult(r), sameResult(json(f(original + ".json"))));
  }
} else throw Error("expected train, run, repeat-sql or rollback");
