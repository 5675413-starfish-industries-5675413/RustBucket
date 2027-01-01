import { sample, check, auditControls } from "./controls.mjs";
import assert from "node:assert/strict";
import { join, resolve, sep } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { host, digest } from "./profile.mjs";
import { power } from "../decision/system.mjs";
import { read, local } from "../opportunity/scan.mjs";
import { protocol, schedule, select, decide } from "./strategy.mjs";
const cli = fileURLToPath(new URL("cli.mjs", import.meta.url));
const hash = (x) => digest(JSON.stringify(x));
const json = (f) => JSON.parse(read(f, 16777216));
const put = (file, v) =>
  writeFileSync(file, JSON.stringify(v) + "\n", { flag: "wx", mode: 0o600 });
function environment() {
  const env = { ...process.env };
  for (const k of Object.keys(env))
    if (
      k.startsWith("RB_") ||
      [
        "NODE_OPTIONS",
        "NODE_COMPILE_CACHE",
        "NODE_PATH",
        "NODE_V8_COVERAGE",
      ].includes(k)
    )
      delete env[k];
  return env;
}
const invoke = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [cli, ...args], {
      env: environment(),
      stdio: ["ignore", "pipe", "inherit"],
      timeout: 600000,
      encoding: "utf8",
    }),
  );
function stats(trace, mode, models) {
  if (["original", "off", "rollback"].includes(mode)) {
    assert.equal(trace.length, 0);
    return { native: 0, js: 0, loads: 0 };
  }
  assert.ok(trace.length && trace.length <= 256, "missing dispatch evidence");
  const totals = { native: 0, js: 0, loads: 0 };
  for (const row of trace) {
    assert.deepEqual(Object.keys(row).sort(), [...models].sort());
    for (const s of Object.values(row)) {
      assert.ok(
        s.mode === mode && !s.disabled && !s.unavailable,
        "route unavailable",
      );
      for (const key of Object.keys(totals)) {
        assert.ok(Number.isSafeInteger(s[key]) && s[key] >= 0);
        totals[key] += s[key];
      }
    }
  }
  return totals;
}
export function auditWorkflow(file, pin) {
  const bytes = read(file, 16777216);
  assert.equal(digest(bytes), pin, "workflow digest mismatch");
  const r = JSON.parse(bytes);
  assert.deepEqual(r.protocol, protocol);
  assert.equal(r.schema, "rustbucket/workflow-v1");
  assert.ok(r.jobs.length > 0 && r.restored && r.tests.original.passed > 0);
  assert.deepEqual(r.tests.original, r.tests.patched);
  assert.deepEqual(r.tests.original, r.tests.restored);
  const summary = [];
  for (const j of r.jobs) {
    for (const row of [
      ...j.train,
      ...j.validate,
      j.rollback,
      ...(j.observation ? [j.observation] : []),
    ]) {
      assert.equal(row.power, r.power);
      const { js, native, loads } = row;
      assert.deepEqual(stats(row.trace, row.runtime, r.exports), {
        js,
        native,
        loads,
      });
      assert.equal(row.runtime, j.routes[row.slot.mode] ?? row.slot.mode);
      assert.equal(hash(row.result), row.output);
    }
    assert.equal(j.rollback.runtime, "rollback");
    assert.equal(j.rollback.output, j.validate[0].output, "rollback mismatch");
    if (j.observation) assert.equal(j.observation.output, j.train[0].output);
    const decision = decide(j.spec, j.train, j.validate, j.lock);
    assert.deepEqual(j.decision, decision);
    summary.push({
      job: j.spec.id,
      selected: decision.selected,
      reason: decision.reason,
    });
  }
  auditControls(r);
  return summary;
}
export async function workflow(adapterPath, workspace, output, target = null) {
  const machine = host(),
    source = power();
  function monitor() {
    const x = sample();
    check(machine, source, target, x);
    return x;
  }
  const controls = {
    schema: "rustbucket/controls-v1",
    dedicated: target !== null,
    target,
    start: monitor(),
  };
  const adapterFile = realpathSync(adapterPath),
    root = realpathSync(workspace);
  const adapter = await import(pathToFileURL(adapterFile));
  const started = process.hrtime.bigint();
  mkdirSync(output, { mode: 0o700 });
  const out = realpathSync(output),
    path = (f) => join(out, f),
    bundle = path("bundle");
  const config = await adapter.configure(root, out);
  const { file, module, exports: names, jobs } = config;
  const app = realpathSync(config.app),
    base = realpathSync(config.base);
  assert.ok(
    app !== base && app.startsWith(root + sep) && base.startsWith(root + sep),
  );
  for (const dir of [base, app])
    assert.ok(!out.startsWith(dir + sep) && !dir.startsWith(out + sep));
  assert.ok(
    jobs.length &&
      jobs.length <= 16 &&
      new Set(jobs.map((j) => j.id)).size === jobs.length,
  );
  const baseline = [file, module].map((n) => digest(read(local(base, n))));
  const checkSource = (dir, expected) =>
    assert.deepEqual(
      [file, module].map((n) => digest(read(local(dir, n)))),
      expected,
      "application drift",
    );
  checkSource(app, baseline);
  const guard = () => {
    assert.deepEqual(host(), machine);
    assert.equal(power(), source, "power drift");
  };
  const review = invoke("inspect", app, file);
  assert.ok(names.every((n) => review.candidates.some((c) => c.name === n)));
  const { candidate } = invoke("batch", app, file, bundle, ...names);
  const { verified, results } = invoke("build", app, bundle, candidate, module);
  const profileFile = path("profile.json");
  const { profile, rules, calibration } = invoke(
    "calibrate",
    app,
    bundle,
    candidate,
    verified,
    profileFile,
    ...(target ? [target] : []),
  );
  controls.calibration = calibration;
  const routeArgs = [
    "plan-route",
    bundle,
    candidate,
    verified,
    profileFile,
    profile,
  ];
  const initial = invoke(...routeArgs);
  const models = json(join(bundle, "candidate.json"));
  const tests = {};
  const runTests = async (stage, folder, env) => {
    const receipt = await adapter.verify({
      root,
      out,
      stage,
      app: folder,
      env,
    });
    assert.ok(
      Number.isSafeInteger(receipt.passed) &&
        receipt.passed > 0 &&
        receipt.failed === 0,
    );
    assert.match(receipt.titles, /^[0-9a-f]{64}$/);
    if (tests.original) assert.deepEqual(receipt, tests.original, "test drift");
    tests[stage] = receipt;
  };
  const report = {
    schema: "rustbucket/workflow-v1",
    protocol,
    controls,
    adapter: digest(read(adapterFile)),
    machine,
    power: source,
    candidate,
    verified,
    profile,
    rules,
    results,
    review,
    exports: names,
    tests,
    jobs: [],
    restored: false,
  };
  const routes = (mode, plan, trace) => {
    const env = environment();
    if (config.nodeOptions) env.NODE_OPTIONS = config.nodeOptions;
    if (["original", "off", "rollback"].includes(mode)) return env;
    Object.assign(env, {
      RB_CANDIDATE_PIN: candidate,
      RB_VERIFIED_PIN: verified,
      RB_PROFILE_FILE: profileFile,
      RB_PROFILE_PIN: profile,
      RB_BATCH_MODE: mode,
      RB_GENERATED_TRACE: trace,
    });
    if (["observe", "workload"].includes(mode)) Object.assign(env, plan.env);
    env.NODE_OPTIONS = [
      env.NODE_OPTIONS,
      "--import=" + pathToFileURL(join(bundle, "route.mjs")),
    ]
      .filter(Boolean)
      .join(" ");
    return env;
  };
  await runTests("original", base, routes("original"));
  checkSource(base, baseline);
  let patched;
  function launch(job, slot, plan, runtime) {
    const prefix = [job.id, slot.phase, slot.block, slot.mode].join("-");
    const trace = path(prefix + ".jsonl"),
      dest = path(prefix + ".out");
    const cwd = runtime === "original" ? base : app;
    const env = routes(runtime, plan, trace);
    const fixture = job[slot.phase === "train" ? "train" : "validate"];
    const args = adapter.command({ fixture, cwd, dest });
    assert.ok(
      Array.isArray(args) &&
        args.length > 0 &&
        !existsSync(trace) &&
        !existsSync(dest),
    );
    guard();
    const before = monitor();
    const start = Date.now(),
      t = process.hrtime.bigint();
    const child = spawnSync(process.execPath, args, {
      cwd,
      env,
      timeout: 90000,
      maxBuffer: 8388608,
      encoding: "utf8",
    });
    const ns = Number(process.hrtime.bigint() - t),
      end = Date.now();
    assert.equal(
      child.status,
      0,
      child.stderr?.slice(0, 450) ?? child.error?.message,
    );
    const after = monitor();
    const result = adapter.inspect({
      fixture,
      cwd,
      dest,
      start,
      end,
      stdout: child.stdout,
      stderr: child.stderr,
    });
    assert.match(result.persisted, /^[0-9a-f]{64}$/);
    const lines = existsSync(trace)
      ? read(trace, 2097152)
          .toString()
          .trim()
          .split("\n")
          .map((t) => JSON.parse(t))
      : [];
    const row = {
      slot,
      before,
      after,
      runtime,
      ns,
      start,
      end,
      power: source,
      result,
      output: hash(result),
      trace: lines,
      ...stats(lines, runtime, names),
    };
    put(path(prefix + ".json"), row);
    return row;
  }
  const plans = new Map();
  invoke("apply", app, bundle, candidate, verified);
  try {
    await adapter.build({ app, env: environment() });
    patched = [models.after, digest(read(local(app, module)))];
    assert.notEqual(patched[1], baseline[1]);
    checkSource(app, patched);
    await runTests("patched", app, routes("lazy", null, path("tests.jsonl")));
    checkSource(app, patched);
    const commonNs = Number(process.hrtime.bigint() - started);
    for (const job of jobs) {
      assert.match(job.id, /^[a-z][a-z0-9-]{0,47}$/);
      const inputs = { train: job.train.digest, validate: job.validate.digest };
      for (const pin of Object.values(inputs))
        assert.match(pin, /^[a-f0-9]{64}$/);
      assert.notEqual(inputs.train, inputs.validate, "reused holdout");
      const begin = process.hrtime.bigint();
      let observation = null,
        plan = initial;
      if (plan.mode === "observe") {
        observation = launch(
          job,
          { phase: "train", block: -2, mode: "observe" },
          plan,
          "observe",
        );
        const trace = path(job.id + "-train--2-observe.jsonl");
        plan = invoke(...routeArgs, trace, digest(read(trace)));
      }
      const modes = [
        "original",
        job.optimized ? "js" : "off",
        "fixed",
        "adaptive",
      ];
      if (plan.mode === "workload") modes.push("workload");
      const spec = {
        id: job.id,
        horizon: job.horizon,
        inputs,
        modes,
        setupNs: commonNs + Number(process.hrtime.bigint() - begin),
      };
      const j = {
        spec,
        routes: { fixed: job.fixed ?? "lazy" },
        observation,
        exports: plan.exports,
      };
      assert.ok(["auto", "lazy"].includes(j.routes.fixed));
      const measure = (phase) => {
        const series = [];
        for (const slot of schedule(modes, phase)) {
          const row = launch(job, slot, plan, j.routes[slot.mode] ?? slot.mode);
          if (series.length)
            assert.equal(row.output, series[0].output, "behavior drift");
          series.push(row);
        }
        checkSource(base, baseline);
        checkSource(app, patched);
        return series;
      };
      j.train = measure("train");
      if (observation) assert.equal(j.train[0].output, observation.output);
      j.lock = select(spec, j.train);
      put(path(job.id + ".lock.json"), { spec, lock: j.lock });
      console.error(job.id, "locked", j.lock.candidate);
      j.validate = measure("validate");
      j.decision = decide(spec, j.train, j.validate, j.lock);
      report.jobs.push(j);
      plans.set(job.id, plan);
      console.error(job.id, "selected", j.decision.selected);
    }
  } finally {
    invoke("rollback", app, bundle, candidate);
    await adapter.build({ app, env: environment() });
    checkSource(app, baseline);
    await runTests("restored", app, routes("rollback"));
    checkSource(app, baseline);
    checkSource(base, baseline);
  }
  for (const [index, j] of report.jobs.entries()) {
    const job = jobs[index];
    j.rollback = launch(
      job,
      { phase: "validate", block: -3, mode: "rollback" },
      null,
      "rollback",
    );
    assert.equal(j.rollback.output, j.validate[0].output);
    const chosen = j.decision.selected;
    const env = routes(
      j.routes[chosen] ?? chosen,
      plans.get(job.id),
      undefined,
    );
    const options = Object.fromEntries(
      Object.entries(env).filter(
        ([k, v]) =>
          v !== undefined &&
          (k.startsWith("RB_") ||
            (k === "NODE_OPTIONS" && chosen !== "original")),
      ),
    );
    put(path(job.id + ".launch.json"), {
      candidate,
      verified,
      profile,
      selected: chosen,
      input: j.spec.inputs.validate,
      patched: chosen !== "original",
      options,
    });
  }
  guard();
  controls.end = monitor();
  controls.elapsedNs = Number(process.hrtime.bigint() - started);
  auditControls(report);
  report.restored = true;
  const receipt = path("evidence.json");
  put(receipt, report);
  const pin = digest(read(receipt, 16777216));
  return { pin, decisions: auditWorkflow(receipt, pin), restored: true };
}
