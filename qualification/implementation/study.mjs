import assert from "node:assert/strict";
import {
  readFileSync,
  readdirSync,
  realpathSync,
  mkdirSync,
  existsSync,
  writeFileSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { host, power } from "../../distribution/decision/system.mjs";
import { hash, sha } from "../../distribution/decision/protocol.mjs";
import { protocol, schedule, analyze, tree, jobs } from "./protocol.mjs";
import { here, json, envFor, save, restore, tests, rows } from "./common.mjs";
const tool = () =>
  hash(
    [
      "study.mjs",
      "common.mjs",
      "protocol.mjs",
      "prepare.mjs",
      "probe.mjs",
      "../typedoc/bridge.mjs",
    ].map((f) => sha(readFileSync(join(here, f)))),
  );
function render(path, job, start, end) {
  let lastmod = null,
    pages = 0,
    tags = 0;
  const files = {};
  for (const f of readdirSync(path, { recursive: true, withFileTypes: true })) {
    if (f.isDirectory()) continue;
    assert.ok(f.isFile());
    const name = join(f.parentPath, f.name).slice(path.length + 1);
    const bytes = readFileSync(join(path, name));
    if (name.endsWith(".html")) pages++;
    if (name !== "sitemap.xml") files[name] = sha(bytes);
    else
      files[name] = sha(
        bytes.toString().replace(/<lastmod>([^<]+)<\/lastmod>/g, (_, stamp) => {
          const time = Date.parse(stamp);
          assert.equal(new Date(time).toISOString(), stamp);
          assert.ok(time >= start && time <= end);
          lastmod ??= time;
          assert.equal(time, lastmod);
          tags++;
          return "<lastmod>TIME</lastmod>";
        }),
      );
  }
  assert.equal(tags, protocol.pages[job]);
  assert.equal(pages, tags);
  assert.ok(files["index.html"]);
  return {
    pages,
    files: Object.keys(files).length,
    digest: tree(files),
    lastmod,
  };
}
function snapshots(app, out) {
  const root = dirname(app);
  const files = {};
  for (const d of ["app", "base", "score"]) {
    const dir = join(root, d);
    const src = join(dir, "src/lib/utils-common/string.ts");
    const meta = json(join(out, "bundle/candidate.json"));
    assert.equal(
      sha(readFileSync(src)),
      d === "app" ? meta.after : meta.before,
    );
    tests(dir);
    files[d] = Object.fromEntries(
      [
        "bin/typedoc",
        "package.json",
        "pnpm-lock.yaml",
        ".config/typedoc.json",
        ...readdirSync(join(dir, "dist"), { recursive: true })
          .filter((x) => x.endsWith(".js"))
          .sort()
          .map((x) => "dist/" + x),
      ].map((f) => [f, sha(readFileSync(join(dir, f)))]),
    );
  }
  for (const name of ["utils-common.js"])
    assert.equal(
      new Set(Object.values(files).map((f) => f["dist/" + name])).size,
      3,
    );
  for (const name of [
    "bin/typedoc",
    "dist/cli.js",
    "dist/index.js",
    "pnpm-lock.yaml",
    "package.json",
    ".config/typedoc.json",
  ])
    assert.equal(new Set(Object.values(files).map((f) => f[name])).size, 1);
  return files;
}
function trial(root, out, folder, slot, i) {
  const { arm, job } = slot;
  const d = arm === "scorer" ? "score" : arm === "original" ? "base" : "app";
  const cwd = join(root, d);
  const output = join(folder, "render-" + i),
    trace = join(folder, "trace-" + i);
  const config = join(folder, d + ".json");
  assert.ok(!existsSync(output) && !existsSync(trace));
  const args = [
    "bin/typedoc",
    ...(job === "typo"
      ? [protocol.option]
      : [
          "--entryPoints",
          job === "api" ? protocol.entry : protocol.include,
          "--out",
          output,
          ...(job === "include" ? ["--tsconfig", config] : []),
        ]),
  ];
  const env = envFor(arm, out, trace);
  const before = power();
  const start = Date.now(),
    clock = process.hrtime.bigint();
  const proc = spawnSync(process.execPath, args, {
    cwd,
    env,
    timeout: 60000,
    encoding: "utf8",
    maxBuffer: 2097152,
  });
  const ns = Number(process.hrtime.bigint() - clock),
    end = Date.now();
  const after = power();
  if (proc.error) throw proc.error;
  assert.equal(proc.status, job === "typo" ? 1 : 0, proc.stderr);
  if (job === "typo")
    assert.match(
      proc.stderr,
      /Unknown option: --entryPints,[\s\S]*entryPoints/,
    );
  const normalize = (s) =>
    s
      .replaceAll(output, "OUTPUT")
      .replaceAll(config, "CONFIG")
      .replace(/^(\[debug\].*?)(?:\d+ms)/gm, "$1TIME");
  const observation = {
    slot,
    start,
    end,
    before,
    after,
    ns,
    status: proc.status,
    stdout: sha(normalize(proc.stdout)),
    stderr: sha(normalize(proc.stderr)),
    trace: rows(trace),
    render: job === "typo" ? null : render(output, job, start, end),
  };
  writeFileSync(join(folder, i + ".stdout"), proc.stdout);
  writeFileSync(join(folder, i + ".stderr"), proc.stderr);
  return observation;
}
function audit(dir, pin) {
  const raw = readFileSync(join(dir, "receipt.json"));
  assert.equal(sha(raw), pin);
  const index = JSON.parse(raw);
  function load(f) {
    const data = readFileSync(join(dir, f));
    assert.equal(sha(data), index[f], "drift " + f);
    return JSON.parse(data);
  }
  const meta = load("metadata.json");
  assert.equal(meta.tool, tool());
  const runs = schedule().map((_, i) => load(i + ".json"));
  const report = analyze(meta, runs);
  assert.deepEqual(load("report.json"), report);
  const cold = load("cold.json");
  assert.equal(cold.length, jobs.length);
  for (const [i, r] of cold.entries()) {
    const original = runs.find(
      (t) => t.slot.job === jobs[i] && t.slot.arm === "original",
    );
    assert.equal(r.slot.arm, "rollback");
    assert.equal(r.slot.job, jobs[i]);
    for (const k of ["stdout", "stderr", "status"])
      assert.equal(r[k], original[k]);
    assert.equal(r.render?.digest, original.render?.digest);
    assert.deepEqual(r.trace, []);
  }
  const suites = [
    "baseline",
    "scorer-suite",
    "generated-suite",
    "rollback-suite",
  ].map((name) => load(name + ".json"));
  for (const suite of suites) {
    for (const key of ["files", "titles", "passes", "pending", "failures"])
      assert.equal(suite[key], suites[0][key]);
  }
  assert.equal(suites[0].passes, 1059);
  assert.equal(suites[0].failures, 0);
  assert.deepEqual(suites[3].calls, []);
  assert.ok(suites[1].nativeCalls > 0);
  const checked = load("pins.json");
  const probe = load("probe.json");
  assert.ok(probe.disabled);
  for (const name of ["escapeHtml", "escapeRegExp"]) {
    assert.ok(suites[2].calls.some((r) => r[name].calls > 0));
    assert.equal(checked.results[name].cases + 3, probe.stats[name].calls);
    assert.equal(probe.stats[name].fallback, 4);
  }
  assert.ok(!existsSync(join(dir, "invalid.json")));
  assert.deepEqual(
    readdirSync(dir).sort(),
    [...Object.keys(index), "receipt.json"].sort(),
  );
  return {
    pin,
    decision: report.decision,
    trials: runs.length,
    restored: true,
  };
}
function run(app, out) {
  const root = dirname(app);
  const dir = join(out, "evidence"),
    folder = join(root, "outputs");
  mkdirSync(dir);
  mkdirSync(folder);
  const index = {};
  const put = (file, value) => (index[file] = save(join(dir, file), value));
  try {
    for (const d of ["app", "score", "base"])
      save(join(folder, d + ".json"), {
        compilerOptions: { target: "es2024", types: [], module: "nodenext" },
        files: ["../" + d + "/" + protocol.include],
      });
    const runs = [];
    try {
      const meta = {
        tool: tool(),
        protocol,
        host: host(),
        power: power(),
        sources: snapshots(app, out),
      };
      assert.ok(!meta.host.ci);
      put("metadata.json", meta);
      for (const [i, slot] of schedule().entries()) {
        const r = trial(root, out, folder, slot, i);
        put(i + ".json", r);
        assert.ok(r.before === meta.power && r.after === meta.power);
        const first = runs.find((t) => t.slot.job === slot.job);
        if (first) {
          assert.equal(r.stdout, first.stdout, "stdout drift");
          assert.equal(r.stderr, first.stderr, "stderr drift");
          assert.equal(r.render?.digest, first.render?.digest, "output drift");
        }
        runs.push(r);
        if (i % 12 === 11) console.error("finished block", slot.block);
      }
      assert.deepEqual(host(), meta.host);
      assert.deepEqual(snapshots(app, out), meta.sources);
      put("report.json", analyze(meta, runs));
    } finally {
      restore(app, out);
    }
    put(
      "cold.json",
      jobs.map((job, i) =>
        trial(root, out, folder, { block: 12, job, arm: "rollback" }, i + 1000),
      ),
    );
    for (const name of [
      "baseline",
      "scorer-suite",
      "generated-suite",
      "rollback-suite",
      "pins",
      "probe",
    ])
      put(name + ".json", json(join(out, name + ".json")));
    return audit(dir, save(join(dir, "receipt.json"), index));
  } catch (error) {
    save(join(dir, "invalid.json"), { error: error.message.slice(0, 500) });
    throw error;
  }
}
function pilot(app, out) {
  const root = dirname(app),
    folder = join(root, "pilot");
  mkdirSync(folder);
  snapshots(app, out);
  for (const d of ["app", "base", "score"])
    save(join(folder, d + ".json"), {
      compilerOptions: { target: "es2024", types: [], module: "nodenext" },
      files: ["../" + d + "/" + protocol.include],
    });
  const results = schedule()
    .slice(0, 12)
    .map((slot, i) => trial(root, out, folder, slot, i));
  save(join(out, "pilot.json"), results);
  for (const job of jobs) {
    const same = results.filter((r) => r.slot.job === job);
    for (const k of ["stdout", "stderr"])
      assert.equal(new Set(same.map((r) => r[k])).size, 1, job + " " + k);
    assert.equal(
      new Set(same.map((r) => r.render?.digest)).size,
      1,
      job + " output",
    );
  }
  return { checked: results.length };
}
const [mode, a, b] = process.argv.slice(2);
assert.ok(["pilot", "run", "audit"].includes(mode) && a && b);
console.log(
  JSON.stringify(
    mode === "pilot"
      ? pilot(realpathSync(a), realpathSync(b))
      : mode === "run"
        ? run(realpathSync(a), realpathSync(b))
        : audit(realpathSync(a), b),
  ),
);
