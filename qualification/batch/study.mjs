import assert from "node:assert/strict";
import {
  readFileSync,
  mkdirSync,
  realpathSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  call,
  cli,
  prior,
  tests,
  json,
  save,
} from "../implementation/common.mjs";
import { protocol, schedule, check, analyze } from "./protocol.mjs";
import { fixtures, stage, workloads, launch } from "./measure.mjs";
import { sha, hash } from "../../distribution/decision/protocol.mjs";
import { host, power } from "../../distribution/decision/system.mjs";
const digest = (p) => sha(readFileSync(p));
const tool = () =>
  hash(
    [
      "measure.mjs",
      "protocol.mjs",
      "study.mjs",
      "../implementation/common.mjs",
      "prepare.mjs",
    ].map((f) => digest(join(import.meta.dirname, f))),
  );
function inputs(root, folder, out) {
  const files = fixtures(root);
  for (const [name, text] of Object.entries(files))
    assert.equal(digest(join(folder, name)), sha(text));
  const pins = json(join(out, "pins.json")),
    bundle = join(out, "bundle");
  assert.equal(digest(join(bundle, "candidate.json")), pins.candidate);
  assert.equal(digest(join(bundle, "verified.json")), pins.verified);
  const m = json(join(bundle, "candidate.json"));
  for (const [name, value] of Object.entries(m.files))
    assert.equal(digest(join(bundle, name)), value);
  assert.equal(
    digest(join(bundle, "editDistance/binding/native.node")),
    pins.results.editDistance.binary,
  );
  const sources = {};
  for (const d of ["app", "base"]) {
    const dir = join(root, d);
    tests(dir);
    assert.equal(digest(join(dir, m.file)), d === "app" ? m.after : m.before);
    const hashes = {};
    for (const name of [
      "bin/typedoc",
      "package.json",
      "pnpm-lock.yaml",
      ".config/typedoc.json",
      "dist/cli.js",
      "dist/index.js",
      "dist/utils-common.js",
    ])
      hashes[name] = digest(join(dir, name));
    sources[d] = hashes;
  }
  for (const key of Object.keys(sources.base))
    if (key !== "dist/utils-common.js")
      assert.equal(sources.base[key], sources.app[key]);
  assert.notEqual(
    sources.base["dist/utils-common.js"],
    sources.app["dist/utils-common.js"],
  );
  return { sources, pins, fixture: hash(files) };
}
function audit(dir, pin) {
  const receipt = join(dir, "receipt.json");
  assert.equal(digest(receipt), pin, "bad study pin");
  const index = json(receipt),
    used = ["receipt.json"];
  function read(name) {
    const file = join(dir, name + ".json");
    assert.equal(digest(file), index[name + ".json"], "changed " + name);
    used.push(name + ".json");
    return json(file);
  }
  const meta = read("metadata");
  assert.equal(meta.tool, tool());
  const rows = schedule().map((_, i) => read(i));
  const report = analyze(meta, rows);
  assert.deepEqual(read("report"), report);
  const baseline = read("baseline"),
    suite = read("suite"),
    rollback = read("rollback");
  assert.deepEqual(
    [baseline.passes, baseline.pending, baseline.failures],
    [1059, 4, 0],
  );
  for (const r of [suite, rollback])
    for (const k of ["files", "passes", "pending", "failures", "titles"])
      assert.equal(r[k], baseline[k]);
  assert.ok(suite.trace.some((t) => t.editDistance.native > 0));
  assert.equal(rollback.nativeCalls, 0);
  assert.equal(rollback.observations, baseline.observations);
  const cold = read("cold");
  assert.equal(cold.length, 4);
  for (const [i, job] of Object.keys(workloads).entries()) {
    const original = rows.find(
      (r) => r.slot.arm === "original" && r.slot.job === job,
    );
    assert.deepEqual(
      check(cold[i], { job, arm: "rollback", block: 20 }, meta.power),
      check(original, original.slot, meta.power),
    );
  }
  assert.deepEqual(readdirSync(dir).sort(), used.sort());
  assert.deepEqual(
    Object.keys(index).sort(),
    used.filter((k) => k !== "receipt.json"),
  );
  return {
    pin,
    trials: rows.length,
    measured: 400,
    decision: report.decision,
    qualified: report.qualified,
    restored: true,
  };
}
function run(app, out) {
  const root = dirname(app),
    folder = join(root, "cli-trials"),
    dir = join(out, "evidence");
  assert.ok(!existsSync(folder));
  mkdirSync(dir);
  const index = {},
    put = (name, data) => {
      index[name + ".json"] = save(join(dir, name + ".json"), data);
    };
  try {
    let meta;
    try {
      stage(root, folder);
      meta = {
        protocol,
        tool: tool(),
        host: host(),
        power: power(),
        ...inputs(root, folder, out),
      };
      assert.ok(!meta.host.ci && ["Battery", "AC"].includes(meta.power));
      put("metadata", meta);
      for (const k of ["baseline", "suite"])
        put(k, json(join(out, k + ".json")));
      const refs = {},
        rows = [];
      for (const [i, slot] of schedule().entries()) {
        const row = launch(root, out, folder, slot, i);
        put(i, row);
        const obs = check(row, slot, meta.power);
        refs[slot.job] ??= obs;
        assert.deepEqual(obs, refs[slot.job], "output drift " + i);
        rows.push(row);
        if (i % 20 === 19) console.error("finished block", slot.block);
      }
      assert.deepEqual(host(), meta.host);
      assert.deepEqual({ ...meta, ...inputs(root, folder, out) }, meta);
      put("report", analyze(meta, rows));
    } finally {
      const { candidate } = json(join(out, "pins.json"));
      call(cli, "rollback", app, join(out, "bundle"), candidate);
      put("rollback", call(join(prior, "verify.mjs"), "rollback", app, out));
    }
    put(
      "cold",
      Object.keys(workloads).map((job, i) =>
        launch(
          root,
          out,
          folder,
          { job, arm: "rollback", block: 20 },
          1000 + i,
        ),
      ),
    );
    return audit(dir, save(join(dir, "receipt.json"), index));
  } catch (error) {
    save(join(dir, "invalid.json"), { error: error.message.slice(0, 500) });
    throw error;
  }
}
const [mode, a, b] = process.argv.slice(2);
assert.ok(["audit", "run"].includes(mode));
console.log(
  JSON.stringify(
    mode === "run"
      ? run(realpathSync(a), realpathSync(b))
      : audit(realpathSync(a), b),
  ),
);
