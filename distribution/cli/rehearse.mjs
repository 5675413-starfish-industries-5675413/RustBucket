import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import {
  mkdirSync,
  realpathSync,
  writeFileSync,
  readdirSync,
  lstatSync,
} from "node:fs";
import { strictJson } from "../../dist/scripts/migration/http-config.js";
import { replay } from "./sequence.mjs";
import { destination } from "./onboard.mjs";
import { read, local } from "../opportunity/scan.mjs";
import { digest } from "../implement/profile.mjs";
import { pathName } from "../decision/protocol.mjs";

function pinned(path, pin, max) {
  const data = read(path, max);
  assert.equal(digest(data), pin, "Input pin mismatch");
  return strictJson(data.toString());
}
function save(file, data) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, data, { flag: "wx", mode: 0o600 });
}
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !k.startsWith("RB_") && !["NODE_OPTIONS", "NODE_PATH"].includes(k),
  ),
);
function cli(app, p, reverse) {
  const result = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, "../implement/cli.mjs"),
      reverse ? "rollback" : "apply",
      app,
      p.root,
      p.candidate,
      ...(reverse ? [] : [p.verified]),
    ],
    {
      timeout: 30000,
      killSignal: "SIGKILL",
      env,
      encoding: "utf8",
      maxBuffer: 65536,
    },
  );
  assert.equal(result.status, 0, result.stderr || "Patch process failed");
  assert.equal(JSON.parse(result.stdout).sha256, reverse ? p.before : p.after);
}
function observe(app, probe, active) {
  const proc = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "probe.mjs"), local(app, probe)],
    {
      cwd: app,
      env,
      timeout: 30000,
      killSignal: "SIGKILL",
      maxBuffer: 1048576,
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      input: JSON.stringify(
        active.map(({ root, candidate, verified, route }) => ({
          root,
          candidate,
          verified,
          route,
        })),
      ),
    },
  );
  assert.equal(proc.status, 0, "Probe failed or exceeded limits");
  assert.ok(proc.stdout.length, "Empty probe output");
  const stats = JSON.parse(proc.output[3].toString());
  assert.equal(stats.length, active.length);
  for (const [i, p] of active.entries()) {
    assert.deepEqual(Object.keys(stats[i]).sort(), p.names.toSorted());
    for (const s of Object.values(stats[i]))
      assert.ok(
        s.calls > 0 &&
          s.native > 0 &&
          s.loads === 1 &&
          !s.disabled &&
          !s.unavailable &&
          !s.js &&
          !s.fallback,
        "Missing native coverage or fallback",
      );
  }
  return { output: digest(proc.stdout), stats };
}

function prepare(bundle, base, plan, index) {
  assert.deepEqual(Object.keys(bundle).sort(), [
    "patches",
    "plan",
    "probe",
    "schema",
  ]);
  assert.equal(bundle.schema, "rustbucket/rehearsal-v1");
  pathName(bundle.probe);
  assert.ok(
    Object.hasOwn(index.inventory, bundle.probe) &&
      /\.[cm]?js$/.test(bundle.probe),
    "Use an inventoried JS probe",
  );
  assert.ok(
    Array.isArray(bundle.patches) &&
      bundle.patches.length > 0 &&
      bundle.patches.length <= 32,
    "Select 1 to 32 patches",
  );
  const files = new Set(),
    keys = new Set();
  const position = new Map(plan.waves.flat().map((id, i) => [id, i]));
  const patches = bundle.patches.map((p) => {
    assert.deepEqual(Object.keys(p).sort(), [
      "candidate",
      "directory",
      "verified",
    ]);
    const root = realpathSync(resolve(base, p.directory));
    const meta = pinned(local(root, "candidate.json"), p.candidate);
    const check = pinned(local(root, "verified.json"), p.verified);
    assert.equal(meta.schema, "rustbucket/candidate-v1");
    assert.equal(check.schema, "rustbucket/implementation-check-v1");
    assert.equal(check.candidate, p.candidate);
    const { file, before, after } = meta;
    pathName(file);
    assert.ok(
      Object.hasOwn(index.inventory, file) &&
        index.inventory[file].sha256 === before,
      "Wrong baseline",
    );
    assert.ok(!files.has(file), "One patch per source");
    files.add(file);
    assert.ok(
      meta.files["profile.mjs"] &&
        meta.models.length &&
        meta.models.length <= 16,
      "Batch required",
    );
    let unit, wave;
    const names = [];
    for (const model of meta.models) {
      const c = plan.candidates.find(
        (c) =>
          c.file === file && c.name === model.name && c.kind === model.kind,
      );
      assert.ok(
        c?.generate && !c.gaps.includes("test-source"),
        "Unplanned candidate",
      );
      assert.ok(!keys.has(model.key), "Duplicate route key");
      keys.add(model.key);
      unit = c.unit;
      wave = c.wave;
      names.push(c.name);
    }
    pathName(check.module);
    assert.ok(
      !files.has(check.module) || check.module === file,
      "Module conflicts with a patch",
    );
    return {
      ...p,
      root,
      file,
      before,
      after,
      unit,
      wave,
      names,
      route: meta.files["route.mjs"],
      module: check.module,
      compiled: check.compiled,
    };
  });
  for (const p of patches)
    assert.ok(
      !files.has(p.module) || p.module === p.file,
      "Module conflicts with a patch",
    );
  return patches.sort(
    (a, b) =>
      position.get(a.unit) - position.get(b.unit) || (a.file < b.file ? -1 : 1),
  );
}

// An attempted patch can have renamed the source even if its process failed.
// Inspect the file, never overwrite an unknown digest, and still try other owners.
export function unwind(attempted, current, restore) {
  const restored = [],
    conflicts = [];
  for (const p of attempted.toReversed()) {
    try {
      const value = current(p);
      if (value !== p.before) {
        assert.equal(value, p.after);
        restore(p);
        assert.equal(current(p), p.before);
      }
      restored.push(p.file);
    } catch {
      conflicts.push(p.file);
    }
  }
  return { restored, conflicts };
}
export async function rehearse(input, pin, file, bundlePin, out) {
  const { plan, index } = await replay(input, pin);
  const bundle = pinned(file, bundlePin, 65536);
  assert.equal(bundle.plan, pin, "Wrong sequence");
  const patches = prepare(bundle, dirname(realpathSync(file)), plan, index);
  const dir = destination(plan.project, out);
  for (const other of [
    realpathSync(input),
    plan.scopes,
    ...patches.map((p) => p.root),
  ])
    destination(other, dir);
  mkdirSync(dir, { mode: 0o700 });
  const app = join(dir, "app");
  const inventory = new Map(
    Object.entries(index.inventory).map(([name, v]) => [name, v.sha256]),
  );
  for (const p of patches) {
    if (inventory.has(p.module))
      assert.equal(inventory.get(p.module), p.compiled, "Module drift");
    inventory.set(p.module, p.compiled);
  }
  let total = 0;
  for (const [name, expected] of inventory) {
    const source = join(plan.project, name);
    assert.equal(realpathSync(source), source);
    const bytes = read(source);
    total += bytes.length;
    assert.ok(total <= 192 * 1024 * 1024, "Copy limit");
    assert.equal(digest(bytes), expected, "Baseline drift");
    save(join(app, name), bytes);
  }
  const directories = new Set(["."]);
  for (const name of inventory.keys()) {
    let parent = dirname(name);
    while (!directories.has(parent)) {
      directories.add(parent);
      parent = dirname(parent);
    }
  }
  function verify(active) {
    for (const name of directories) {
      const folder = join(app, name);
      assert.ok(
        lstatSync(folder).isDirectory() && realpathSync(folder) === folder,
        "Linked staging directory",
      );
      for (const file of readdirSync(folder)) {
        const child = join(name, file);
        assert.ok(
          inventory.has(child) || directories.has(child),
          "Unexpected staged path: " + child,
        );
      }
    }
    const changes = new Map(active.map((p) => [p.file, p.after]));
    for (const [name, before] of inventory) {
      const target = join(app, name);
      assert.equal(realpathSync(target), target);
      assert.equal(
        digest(read(target)),
        changes.get(name) ?? before,
        "Staged drift: " + name,
      );
    }
  }
  const attempted = [],
    observations = [];
  const receipt = {
    schema: "rustbucket/rehearsal-result-v1",
    plan: pin,
    bundle: bundlePin,
    observations,
    applied: [],
    status: "failed",
  };
  let original;
  function check(stage, active) {
    verify(active);
    const observation = observe(app, bundle.probe, active);
    observations.push({
      stage,
      active: active.map((p) => p.file),
      ...observation,
    });
    verify(active);
    original ??= observation.output;
    assert.equal(observation.output, original, "Probe output mismatch");
  }
  try {
    check("original", []);
    for (const [i, p] of patches.entries()) {
      attempted.push(p);
      cli(app, p, false);
      receipt.applied.push({ file: p.file, unit: p.unit, wave: p.wave });
      if (patches[i + 1]?.wave !== p.wave) check("wave-" + p.wave, attempted);
    }
    receipt.status = "passed";
  } catch (e) {
    receipt.error = e.message.slice(0, 600);
  }
  const recovery = unwind(
    attempted,
    (p) => digest(read(local(app, p.file))),
    (p) => cli(app, p, true),
  );
  receipt.rollback = recovery;
  try {
    assert.ok(!recovery.conflicts.length, "Rollback conflict");
    assert.ok(original, "Original probe incomplete");
    check("restored", []);
    await replay(input, pin);
    recovery.verified = true;
  } catch (e) {
    recovery.verified = false;
    recovery.error = e.message.slice(0, 600);
    receipt.status = "failed";
  }
  const data = JSON.stringify(receipt) + "\n";
  save(join(dir, "result.json"), data);
  assert.equal(receipt.status, "passed", receipt.error ?? recovery.error);
  return {
    status: "rehearsed",
    pin: digest(data),
    patches: patches.length,
    restored: recovery.verified,
  };
}
