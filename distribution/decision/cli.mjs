import { spawnSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  realpathSync,
  lstatSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import assert from "node:assert/strict";
import {
  sha,
  hash,
  validate,
  schedule,
  verifyTrial,
  pathName,
  rule,
} from "./protocol.mjs";
import { host, power } from "./system.mjs";
import { analyze, markdown } from "./analyze.mjs";
const here = import.meta.dirname;
const tool = () =>
  hash(
    ["cli", "protocol", "analyze", "measure", "system"].map((id) => {
      // npm prepends the executable header only to cli.mjs.
      return readFileSync(join(here, id + ".mjs"), "utf8").replace(
        /^#!\/usr\/bin\/env node\n/,
        "",
      );
    }),
  );
function read(file, max = 8 * 1024 * 1024) {
  const stat = lstatSync(file);
  assert.ok(stat.isFile() && stat.size <= max, "expected bounded regular file");
  return readFileSync(file);
}
function json(file) {
  return JSON.parse(read(file));
}
function write(file, obj) {
  const data = typeof obj === "string" ? obj : JSON.stringify(obj) + "\n";
  writeFileSync(file, data, { flag: "wx", mode: 0o600 });
  return sha(data);
}
function source(root, name) {
  pathName(name);
  const file = join(root, name);
  assert.equal(realpathSync(file), file, "symlink in project input");
  return file;
}
function snapshot(root, plan) {
  const names = [plan.adapter, plan.fixtures, ...plan.sources];
  if (plan.binding) {
    const b = plan.binding;
    const { files, schema } = json(source(root, b + "/manifest.json"));
    assert.equal(schema, "rustbucket/binding-v1");
    for (const js of ["index.mjs", "integrity.mjs", "platform.mjs"]) {
      assert.equal(
        files[js],
        sha(read(join(here, "../binding", js))),
        "unsupported binding wrapper",
      );
      assert.equal(
        sha(read(source(root, b + "/" + js))),
        files[js],
        "changed binding wrapper",
      );
    }
    names.push(
      ...[
        "build.json",
        "manifest.json",
        "native.node",
        ...Object.keys(files),
      ].map((p) => b + "/" + p),
    );
  }
  return Object.fromEntries(
    names
      .toSorted()
      .map((name) => [name, sha(read(source(root, name), 64 * 1024 * 1024))]),
  );
}
function launch(root, manifest, block, arm) {
  const env = { ...process.env };
  for (const k of [
    "NODE_OPTIONS",
    "NODE_PATH",
    "NODE_COMPILE_CACHE",
    "NODE_V8_COVERAGE",
  ])
    delete env[k];
  const child = spawnSync(
    process.execPath,
    ["--max-old-space-size=384", join(here, "measure.mjs")],
    {
      cwd: root,
      env,
      input: JSON.stringify({ manifest, block, arm }),
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      timeout: manifest.plan.timeoutMs,
      killSignal: "SIGKILL",
      maxBuffer: 1024 * 1024,
    },
  );
  if (child.error || child.status !== 0) {
    const message =
      child.error?.message ?? child.signal ?? child.stderr.slice(0, 1000);
    throw Error("block " + block + " " + arm + " failed: " + message);
  }
  const trial = JSON.parse(child.output[3]);
  return trial;
}
function collect(spec, out) {
  const root = realpathSync(dirname(spec));
  const plan = json(spec);
  const fixtures = json(source(root, plan.fixtures));
  validate(plan, fixtures);
  const manifest = {
    plan,
    fixtures,
    rule,
    tool: tool(),
    host: host(),
    power: power(),
    sources: snapshot(root, plan),
    started: new Date().toISOString(),
  };
  assert.ok(
    Buffer.byteLength(JSON.stringify(manifest)) < 8 * 1024 * 1024,
    "manifest exceeds 8 MiB",
  );
  const index = {
    manifest: write(join(out, "manifest.json"), manifest),
    rows: [],
  };
  const trials = [];
  const guard = () => {
    assert.deepEqual(host(), manifest.host);
    const current = power();
    assert.equal(current, manifest.power, "power changed");
    assert.deepEqual(snapshot(root, plan), manifest.sources, "project drift");
    assert.deepEqual(json(spec), plan, "plan drift");
    assert.equal(tool(), manifest.tool, "runner drift");
    return current;
  };
  for (const [block, order] of schedule(plan).entries()) {
    for (const arm of order) {
      const startPower = guard();
      const trial = launch(root, manifest, block, arm);
      trial.startPower = startPower;
      trial.endPower = guard();
      verifyTrial(trial, manifest, block, arm);
      trials.push(trial);
      const name = block + "-" + arm + ".json";
      index.rows.push([name, write(join(out, name), trial)]);
    }
  }
  const report = analyze(manifest, trials);
  index.report = write(join(out, "report.json"), report);
  index.markdown = write(join(out, "decision.md"), markdown(report));
  const pin = write(join(out, "index.json"), index);
  return audit(out, pin);
}
function audit(out, pin) {
  const indexBytes = read(join(out, "index.json"));
  assert.match(pin, /^[a-f0-9]{64}$/);
  assert.equal(sha(indexBytes), pin, "index pin mismatch");
  const index = JSON.parse(indexBytes);
  const names = ["index.json"];
  function checked(name, expected) {
    names.push(name);
    const data = read(join(out, name));
    assert.equal(sha(data), expected, "digest mismatch for " + name);
    return data;
  }
  const manifest = JSON.parse(checked("manifest.json", index.manifest));
  validate(manifest.plan, manifest.fixtures);
  assert.deepEqual(manifest.rule, rule);
  assert.equal(manifest.tool, tool(), "different decision runner");
  const trials = [];
  for (const [block, arms] of schedule(manifest.plan).entries())
    for (const arm of arms) {
      const name = block + "-" + arm + ".json";
      const row = index.rows[trials.length];
      assert.equal(row?.[0], name, "missing or reordered launch");
      trials.push(JSON.parse(checked(name, row[1])));
    }
  assert.equal(trials.length, index.rows.length);
  const report = analyze(manifest, trials);
  assert.deepEqual(JSON.parse(checked("report.json", index.report)), report);
  assert.equal(
    checked("decision.md", index.markdown).toString(),
    markdown(report),
  );
  assert.deepEqual(
    readdirSync(out).sort(),
    names.sort(),
    "unexpected file or invalid series",
  );
  return {
    status: "audited",
    component: report.component,
    blocks: report.blocks,
    launches: report.launches,
    decision: report.decision,
    indexSha256: pin,
  };
}
try {
  const [mode, a, b] = process.argv.slice(2);
  if (process.argv.length !== 5 || !["run", "audit"].includes(mode))
    throw Error(
      "Usage: rustbucket-decide run PLAN.json NEW_DIRECTORY | audit DIRECTORY INDEX_SHA256",
    );
  if (mode === "audit") console.log(JSON.stringify(audit(resolve(a), b)));
  else {
    const out = resolve(b);
    mkdirSync(out, { mode: 0o700 });
    try {
      console.log(JSON.stringify(collect(resolve(a), out)));
    } catch (e) {
      write(join(out, "invalid.json"), {
        failed: new Date().toISOString(),
        error: e.message.slice(0, 1200),
      });
      throw e;
    }
  }
} catch (e) {
  console.error(e.message.slice(0, 1500));
  process.exitCode = 1;
}
