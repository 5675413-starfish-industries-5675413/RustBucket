import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  realpathSync,
  writeFileSync,
  readdirSync,
  copyFileSync,
  existsSync,
} from "node:fs";
import { join, dirname, resolve, sep } from "node:path";
import { inspect, read, local, snapshot, json } from "./scan.mjs";
import { costs, rank, generate, markdown } from "./rank.mjs";
import { host, power } from "../decision/system.mjs";
import { hash, sha, pathName } from "../decision/protocol.mjs";
const here = import.meta.dirname;
const root = resolve(here, "../..");
const decision = resolve(here, "../decision/cli.mjs");
const tool = () =>
  hash(
    [
      "cli.mjs",
      "scan.mjs",
      "worker.mjs",
      "rank.mjs",
      "probe.ts",
      "probe.rs",
      "../decision/protocol.mjs",
      "../decision/system.mjs",
      "../../dist/scripts/migration/discovery.js",
      "../../dist/distribution/scope.js",
    ].map((f) =>
      sha(
        read(join(here, f))
          .toString()
          .replace(/^#!\/usr\/bin\/env node\n/, ""),
      ),
    ),
  );
const encode = (x) => (typeof x === "string" ? x : JSON.stringify(x) + "\n");
function write(file, value) {
  const bytes = encode(value);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
  return sha(bytes);
}
function outside(project, out) {
  assert.ok(
    !realpathSync(out).startsWith(project + sep),
    "choose a sibling evidence directory outside the project",
  );
}
function configCheck(config, scan) {
  assert.deepEqual(Object.keys(config).sort(), [
    "entry",
    "expected",
    "schema",
    "targets",
    "timeoutMs",
  ]);
  assert.equal(config.schema, "rustbucket/profile-v1");
  assert.ok(
    Number.isSafeInteger(config.timeoutMs) &&
      config.timeoutMs >= 100 &&
      config.timeoutMs <= 60000,
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(config)),
    config,
    "nonportable config",
  );
  assert.ok(Array.isArray(config.targets) && config.targets.length <= 16);
  pathName(config.entry);
  assert.ok(
    Object.hasOwn(scan.sources, config.entry),
    "workload entry outside source inventory",
  );
  const seen = new Set();
  for (const t of config.targets) {
    for (const key of Object.keys(t))
      assert.ok(
        [
          "file",
          "name",
          "fixtures",
          "helpers",
          "optimized",
          "prepare",
          "finish",
          "binding",
          "widths",
        ].includes(key),
        "unknown target field",
      );
    for (const flag of ["optimized", "prepare", "finish"])
      if (Object.hasOwn(t, flag)) assert.equal(typeof t[flag], "boolean");
    for (const value of [t.file, t.fixtures]) pathName(value);
    const k = t.file + "#" + t.name;
    assert.ok(
      !seen.has(k) &&
        scan.candidates.filter((c) => c.file === t.file && c.name === t.name)
          .length === 1,
      "ambiguous or missing target",
    );
    seen.add(k);
    if (t.binding || t.optimized || t.prepare || t.finish) {
      pathName(t.helpers);
      assert.ok(Object.hasOwn(scan.sources, t.helpers), "missing helpers");
    }
    if (t.binding) {
      pathName(t.binding);
      assert.ok(Array.isArray(t.widths) && t.widths[0] === 1);
    } else assert.ok(!t.widths);
  }
}
function bindingFiles(project, binding) {
  const { files, schema } = json(local(project, binding + "/manifest.json"));
  assert.equal(schema, "rustbucket/binding-v1");
  return [
    "manifest.json",
    "build.json",
    "native.node",
    ...Object.keys(files),
  ].map((f) => binding + "/" + f);
}
async function collectInputs(project, spec) {
  const scan = await inspect(project);
  const config = json(spec);
  configCheck(config, scan);
  const files = new Set(Object.keys(scan.sources));
  const inputs = Object.create(null);
  for (const t of config.targets) {
    inputs[t.fixtures] = json(local(project, t.fixtures));
    files.add(t.fixtures);
    if (t.binding)
      for (const name of bindingFiles(project, t.binding)) files.add(name);
  }
  const sources = snapshot(project, [...files].sort());
  for (const [k, h] of Object.entries(scan.sources))
    assert.equal(sources[k], h);
  return { scan, config, inputs, sources };
}
function child(project, input, timeout) {
  const env = { ...process.env };
  for (const k of [
    "NODE_OPTIONS",
    "NODE_PATH",
    "NODE_COMPILE_CACHE",
    "NODE_V8_COVERAGE",
  ])
    delete env[k];
  const r = spawnSync(
    process.execPath,
    ["--max-old-space-size=384", join(here, "worker.mjs")],
    {
      env,
      cwd: project,
      input: JSON.stringify(input),
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      encoding: "utf8",
      maxBuffer: 8388608,
      timeout,
      killSignal: "SIGKILL",
    },
  );
  if (r.error || r.status !== 0)
    throw Error(
      input.mode +
        " failed " +
        (r.error?.message ?? r.signal ?? r.stderr.slice(0, 800)),
    );
  return JSON.parse(r.output[3]);
}
function call(cli, args, timeout = 300000) {
  return JSON.parse(
    execFileSync(process.execPath, [cli, ...args], {
      encoding: "utf8",
      timeout,
      maxBuffer: 4194304,
      killSignal: "SIGKILL",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
}
function probeArgs(dir) {
  return [join(here, "probe.ts"), join(here, "probe.rs"), dir];
}
const bind = join(root, "dist/scripts/bind-migration.js");
function calibrate(out) {
  call(bind, ["generate", ...probeArgs(join(out, "binding"))]);
  const build = call(join(out, "binding/build.mjs"), []);
  return { identity: build.identity, sha256: build.sha256 };
}
function measureProbe(dir) {
  const project = realpathSync(join(dir, "binding"));
  const { identity } = call(bind, ["check", ...probeArgs(project)]);
  const build = json(join(project, "build.json"));
  assert.equal(identity, build.identity);
  assert.equal(sha(read(join(project, "native.node"), 16777216)), build.sha256);
  const windows = child(
    project,
    { mode: "calibrate", entry: "index.mjs", files: [] },
    30000,
  );
  costs(windows);
  return { build, windows };
}
function derived(meta, runs, probe) {
  assert.equal(meta.tool, tool(), "runner drift");
  configCheck(meta.config, meta.scan);
  assert.ok(["AC", "Battery", "unknown"].includes(meta.power));
  if (probe !== null) {
    assert.match(probe.build.sha256, /^[a-f0-9]{64}$/);
    assert.equal(probe.build.os, meta.host.os);
    assert.equal(probe.build.arch, meta.host.arch);
    assert.equal(probe.build.target.node, meta.host.node.slice(1));
    costs(probe.windows);
  }
  const report = rank(meta, runs, probe?.windows ?? null);
  const plans = generate(meta, report);
  // This comment becomes part of the G6.8 source digest. A benchmark from a
  // different profile cannot be linked even if its candidate name is identical.
  const origin = hash([meta, runs, probe]);
  for (const p of Object.values(plans))
    p.js = "// Profile " + origin + "\n" + p.js;
  for (const row of report.ranked)
    if (plans[row.id]) row.plan = plans[row.id].reason;
  const outputs = {
    "report.json": report,
    "opportunities.md": markdown(report, plans),
  };
  for (const [id, p] of Object.entries(plans)) {
    assert.match(id, /^fn-[a-f0-9]{16}$/);
    const dir = "plans/" + id + "/";
    outputs[dir + "plan.json"] = p.plan;
    outputs[dir + p.plan.adapter] = p.js;
    outputs[dir + p.plan.fixtures] = p.data;
  }
  return { report, plans, outputs };
}
const parts = [
  "manifest.json",
  "probe.json",
  "cpu-0.json",
  "cpu-1.json",
  "cpu-2.json",
  "coverage.json",
];
async function profile(spec, out, probeDir) {
  const project = realpathSync(dirname(spec));
  outside(project, out);
  const meta = {
    ...(await collectInputs(project, spec)),
    tool: tool(),
    host: host(),
    power: power(),
    started: new Date().toISOString(),
  };
  assert.ok(
    Buffer.byteLength(encode(meta)) <= 8388608,
    "manifest exceeds 8 MiB",
  );
  const index = {};
  const add = (name, data) => {
    index[name] = write(join(out, name), data);
  };
  add(parts[0], meta);
  const guard = () => {
    assert.deepEqual(host(), meta.host);
    const current = power();
    assert.equal(current, meta.power, "power changed");
    assert.deepEqual(json(spec), meta.config, "config changed");
    assert.deepEqual(
      snapshot(project, Object.keys(meta.sources)),
      meta.sources,
      "source drift",
    );
    return current;
  };
  guard();
  const probe = probeDir ? measureProbe(probeDir) : null;
  add(parts[1], probe);
  const runs = [];
  for (const name of parts.slice(2)) {
    const before = guard();
    const trial = child(
      project,
      {
        mode: name.startsWith("cpu") ? "cpu" : "coverage",
        entry: meta.config.entry,
        files: Object.keys(meta.scan.sources),
        expected: meta.config.expected,
      },
      meta.config.timeoutMs,
    );
    trial.before = before;
    trial.after = guard();
    add(name, trial);
    runs.push(trial);
  }
  assert.deepEqual(await inspect(project), meta.scan, "inventory changed");
  const { outputs } = derived(meta, runs, probe);
  for (const [name, value] of Object.entries(outputs)) add(name, value);
  const pin = write(join(out, "index.json"), index);
  return audit(out, pin).receipt;
}
function audit(dir, pin) {
  const out = realpathSync(dir);
  const data = read(join(out, "index.json"));
  assert.equal(sha(data), pin, "profile pin mismatch");
  const index = JSON.parse(data);
  const checked = (name) => {
    const bytes = read(local(out, name));
    assert.equal(sha(bytes), index[name], "digest mismatch " + name);
    return bytes;
  };
  const [meta, probe, ...runs] = parts.map((f) => JSON.parse(checked(f)));
  const { plans, report, outputs } = derived(meta, runs, probe);
  for (const [name, value] of Object.entries(outputs))
    assert.equal(
      sha(checked(name)),
      sha(encode(value)),
      "recomputation mismatch " + name,
    );
  assert.deepEqual(
    Object.keys(index).sort(),
    [...parts, ...Object.keys(outputs)].sort(),
  );
  assert.ok(!existsSync(join(out, "invalid.json")));
  const actual = readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((f) => !f.isDirectory())
    .map((f) => join(f.parentPath, f.name).slice(out.length + 1))
    .sort();
  assert.deepEqual(
    actual,
    ["index.json", ...Object.keys(index)].sort(),
    "unindexed evidence",
  );
  const receipt = {
    status: "audited",
    indexSha256: pin,
    observed: report.ranked.length,
    plans: Object.keys(plans),
    ready: Object.keys(plans).filter((k) => plans[k].ready),
  };
  return { receipt, meta, plans };
}
function expectedFiles(meta, p) {
  const files = Object.fromEntries(
    p.plan.sources.map((f) => [f, meta.sources[f]]),
  );
  if (p.plan.binding)
    for (const [name, digest] of Object.entries(meta.sources)) {
      if (name.startsWith(p.plan.binding + "/")) files[name] = digest;
    }
  return {
    ...files,
    [p.plan.adapter]: sha(p.js),
    [p.plan.fixtures]: sha(encode(p.data)),
  };
}
function verified(dir, pin, id) {
  const { plans, meta } = audit(dir, pin);
  assert.ok(
    Object.hasOwn(plans, id) && plans[id].ready,
    "candidate requires reviewed fixtures and supported boundary",
  );
  return { meta, p: plans[id] };
}
function link(dir, pin, id, evidence, decisionPin) {
  const { meta, p } = verified(dir, pin, id);
  const result = call(decision, ["audit", evidence, decisionPin]);
  const manifest = json(join(evidence, "manifest.json"));
  assert.deepEqual(manifest.plan, p.plan, "different decision plan");
  assert.deepEqual(manifest.fixtures, p.data, "fixture drift");
  assert.deepEqual(
    manifest.sources,
    expectedFiles(meta, p),
    "decision source drift",
  );
  assert.deepEqual(manifest.host, meta.host, "host mismatch");
  assert.equal(manifest.power, meta.power, "power mismatch");
  return {
    schema: "rustbucket/opportunity-decision-v1",
    profile: pin,
    candidate: id,
    ...result,
  };
}
async function bench(dir, pin, id, project, out) {
  const { p, meta } = verified(dir, pin, id);
  project = realpathSync(project);
  outside(project, out);
  assert.deepEqual(await inspect(project), meta.scan, "inventory drift");
  assert.deepEqual(host(), meta.host, "host changed");
  assert.equal(power(), meta.power, "power changed");
  assert.deepEqual(
    snapshot(project, Object.keys(meta.sources)),
    meta.sources,
    "source drift",
  );
  const stage = join(realpathSync(out), "project");
  const files = expectedFiles(meta, p);
  for (const name of Object.keys(files)) {
    if (name === p.plan.adapter || name === p.plan.fixtures) continue;
    const dest = join(stage, name);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(local(project, name), dest);
  }
  write(join(stage, p.plan.adapter), p.js);
  write(join(stage, p.plan.fixtures), p.data);
  write(join(stage, "rb-plan.json"), p.plan);
  assert.deepEqual(snapshot(stage, Object.keys(files)), files);
  const dest = join(out, "evidence");
  const receipt = call(
    decision,
    ["run", join(stage, "rb-plan.json"), dest],
    900000,
  );
  assert.deepEqual(
    snapshot(project, Object.keys(meta.sources)),
    meta.sources,
    "source drift",
  );
  const result = link(dir, pin, id, dest, receipt.indexSha256);
  write(join(out, "recommendation.json"), result);
  return result;
}
async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "audit" && args.length === 2) return audit(...args).receipt;
  if (mode === "link" && args.length === 5) return link(...args);
  const [a, b, c, d, e] = args;
  const run =
    mode === "profile" && [2, 3].includes(args.length)
      ? () => profile(a, b, c)
      : mode === "scan" && args.length === 2
        ? async () => {
            const project = realpathSync(a);
            outside(project, b);
            const scan = await inspect(project);
            return {
              candidates: scan.candidates.length,
              indexSha256: write(join(b, "scan.json"), scan),
            };
          }
        : mode === "calibrate" && args.length === 1
          ? () => calibrate(a)
          : mode === "bench" && args.length === 5
            ? () => bench(a, b, c, d, e)
            : null;
  if (!run)
    throw Error(
      "Usage: rustbucket-opportunities scan PROJECT OUT | calibrate OUT | profile CONFIG OUT [CALIBRATION] | audit PROFILE PIN | bench PROFILE PIN ID PROJECT OUT | link PROFILE PIN ID EVIDENCE DECISION_PIN",
    );
  const out = mode === "calibrate" ? a : mode === "bench" ? e : b;
  mkdirSync(out, { mode: 0o700 });
  try {
    return await run();
  } catch (err) {
    write(join(out, "invalid.json"), { error: err.message.slice(0, 1200) });
    throw err;
  }
}
try {
  console.log(JSON.stringify(await main()));
} catch (err) {
  console.error(err.message.slice(0, 1500));
  process.exitCode = 1;
}
