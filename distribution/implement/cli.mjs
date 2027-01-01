import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join, dirname, resolve, sep } from "node:path";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  renameSync,
  statSync,
  chmodSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { read, local, snapshot } from "../opportunity/scan.mjs";
import { sha } from "../decision/protocol.mjs";
import { lower, rust, cases, rewrite } from "./lower.mjs";
import {
  inspectBoundaries,
  plan,
  emit,
  vectors as batchCases,
} from "./algorithms.mjs";
const here = import.meta.dirname;
const encode = (v) => JSON.stringify(v, null, 2) + "\n";
function put(file, value) {
  const data = typeof value === "string" ? value : encode(value);
  writeFileSync(file, data, { flag: "wx", mode: 0o600 });
  return sha(data);
}
function pinned(root, file, pin) {
  const data = read(local(root, file));
  assert.equal(sha(data), pin, "wrong " + file + " pin");
  return JSON.parse(data);
}
function call(...args) {
  return JSON.parse(
    execFileSync(process.execPath, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      timeout: 300000,
    }),
  );
}
async function generate(app, file, out, names, batch) {
  assert.ok(
    /\.[cm]?ts$/.test(file) && !/\.d\.[cm]?ts$/.test(file),
    "TypeScript implementation required",
  );
  const dest = join(realpathSync(dirname(out)), out.split(sep).at(-1));
  assert.ok(
    !dest.startsWith(app + sep),
    "output must be outside the application",
  );
  const source = read(local(app, file), 2097152).toString();
  assert.equal(sha(source), sha(read(local(app, file))), "non UTF-8 source");
  const models = await (batch ? plan : lower)(source, names);
  const after = rewrite(source, models);
  assert.equal(rewrite(after, models, true), source);
  mkdirSync(out, { mode: 0o700 });
  const root = realpathSync(out);
  assert.ok(
    !root.startsWith(app + sep),
    "output must be outside the application",
  );
  const files = {};
  const save = (name, value) => {
    files[name] = put(join(root, name), value);
  };
  for (const m of models) {
    const d = m.name + "/";
    mkdirSync(join(root, d));
    if (batch) {
      const result = emit(m);
      save(d + "component.rs", result.rust);
      save(d + "contract.ts", result.contract);
    } else {
      save(d + "component.rs", rust(m));
      save(
        d + "contract.ts",
        "export interface Input { text: string }\nexport interface Output { text: string }\nexport declare function " +
          m.name +
          "(input: Input): Output;\n",
      );
    }
    const vectors = (batch ? batchCases : cases)(m);
    save(d + "cases.json", vectors);
    save(d + "activation.json", vectors.slice(0, 3));
    save(d + "export.json", encode(m.name));
    save(
      d + "differential.mjs",
      readFileSync(
        join(here, batch ? "batch-test.mjs" : "differential.mjs"),
        "utf8",
      ),
    );
  }
  if (batch)
    save("profile.mjs", readFileSync(join(here, "profile.mjs"), "utf8"));
  if (batch)
    save("kernels.mjs", readFileSync(join(here, "kernels.mjs"), "utf8"));
  save(
    "route.mjs",
    readFileSync(join(here, batch ? "batch-route.mjs" : "route.mjs"), "utf8"),
  );
  for (const reverse of [false, true]) {
    const target = local(app, file);
    const result = spawnSync(
      "diff",
      [
        "-u",
        "-L",
        "a/" + file,
        "-L",
        "b/" + file,
        ...(reverse ? ["-", target] : [target, "-"]),
      ],
      { input: after, encoding: "utf8", maxBuffer: 8388608 },
    );
    assert.equal(result.status, 1, "cannot create patch");
    save(reverse ? "rollback.patch" : "apply.patch", result.stdout);
  }
  const record = {
    schema: "rustbucket/candidate-v1",
    file,
    before: sha(source),
    after: sha(after),
    models,
    files,
  };
  return {
    candidate: put(join(root, "candidate.json"), record),
    exports: names,
  };
}
function inputs(root, meta) {
  assert.deepEqual(
    snapshot(root, Object.keys(meta.files)),
    meta.files,
    "candidate drift",
  );
}
function binaries(root, name) {
  const prefix = name + "/binding/";
  const digest = (file) => sha(read(local(root, prefix + file), 16777216));
  const manifest = JSON.parse(read(local(root, prefix + "manifest.json")));
  for (const [f, d] of Object.entries(manifest.files))
    assert.equal(digest(f), d, "binding drift");
  return {
    binary: digest("native.node"),
    manifest: digest("manifest.json"),
    build: digest("build.json"),
  };
}
function build(app, root, pin, module) {
  const meta = pinned(root, "candidate.json", pin);
  const original = local(app, module);
  const guard = () => {
    assert.equal(
      sha(read(local(app, meta.file))),
      meta.before,
      "baseline drift",
    );
    inputs(root, meta);
    return sha(read(original));
  };
  const compiled = guard(),
    results = {};
  for (const { name } of meta.models) {
    const dir = join(root, name),
      binding = join(dir, "binding");
    const args = [join(dir, "contract.ts"), join(dir, "component.rs"), binding];
    const tool = join(here, "../../dist/scripts/bind-migration.js");
    call(tool, "generate", ...args);
    const release = call(join(binding, "build.mjs"));
    assert.equal(call(tool, "check", ...args).identity, release.identity);
    const test = call(join(dir, "differential.mjs"), original);
    assert.ok(test.cases > 0 && test.disabled);
    results[name] = { ...test, ...binaries(root, name) };
  }
  assert.equal(compiled, guard());
  const receipt = {
    schema: "rustbucket/implementation-check-v1",
    candidate: pin,
    module,
    compiled,
    results,
  };
  return { verified: put(join(root, "verified.json"), receipt), results };
}
function patch(app, root, pin, verified, reverse) {
  const meta = pinned(root, "candidate.json", pin);
  const target = local(app, meta.file);
  const source = read(target).toString();
  const before = reverse ? meta.after : meta.before;
  assert.equal(sha(source), before, "source drift or wrong patch direction");
  if (!reverse) {
    inputs(root, meta);
    const check = pinned(root, "verified.json", verified);
    assert.equal(check.candidate, pin);
    assert.equal(
      sha(read(local(app, check.module))),
      check.compiled,
      "compiled baseline drift",
    );
    for (const { name } of meta.models) {
      const r = check.results[name];
      assert.ok(r.cases > 0 && r.disabled);
      for (const [k, v] of Object.entries(binaries(root, name)))
        assert.equal(v, r[k], "release drift");
    }
  }
  const result = rewrite(source, meta.models, reverse);
  assert.equal(
    sha(result),
    reverse ? meta.before : meta.after,
    "patch digest mismatch",
  );
  const tmp = join(dirname(target), ".rustbucket-" + randomUUID());
  put(tmp, result);
  chmodSync(tmp, statSync(target).mode & 0o777);
  assert.equal(
    sha(read(local(app, meta.file))),
    before,
    "source changed during patch",
  );
  renameSync(tmp, target);
  assert.equal(sha(read(target)), sha(result));
  return { state: reverse ? "restored" : "patched", sha256: sha(result) };
}
async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "capture-start" && args.length === 4) {
    const { start } = await import("./capture.mjs");
    return start(...args);
  }
  if (mode === "capture-run" && args.length >= 5) {
    const { run } = await import("./capture.mjs");
    process.exitCode = await run(...args);
    return;
  }
  if (mode === "capture-stop" && args.length === 2) {
    const { stop } = await import("./capture.mjs");
    return stop(...args);
  }
  if (mode === "economics" && args.length === 6) {
    const { economics } = await import("./economics.mjs");
    return economics(...args);
  }
  if (mode === "audit-economics" && args.length === 8) {
    const { replay } = await import("./economics.mjs");
    return replay(...args);
  }
  if (mode === "check-environment" && args.length === 0) {
    const { preflight } = await import("./controls.mjs");
    return preflight();
  }
  if (
    mode === "qualify-controlled" &&
    args.length === 5 &&
    args[4] === "--dedicated"
  ) {
    assert.match(args[3], /^[a-f0-9]{64}$/);
    const { workflow } = await import("./workflow.mjs");
    return workflow(args[0], args[1], args[2], args[3]);
  }
  if (mode === "qualify" && args.length === 3) {
    const { workflow } = await import("./workflow.mjs");
    return workflow(...args);
  }
  if (mode === "audit-qualification" && args.length === 2) {
    const { auditWorkflow } = await import("./workflow.mjs");
    return auditWorkflow(...args);
  }
  if (mode === "plan-route" && [5, 7].includes(args.length)) {
    const { planRoute } = await import("./planner.mjs");
    return planRoute(args);
  }
  if (mode === "audit-profile" && args.length === 2) {
    const { summarize } = await import("./calibrate.mjs");
    const bytes = read(args[0], 2097152);
    assert.equal(sha(bytes), args[1], "profile digest mismatch");
    return summarize(JSON.parse(bytes));
  }
  if (mode === "calibrate" && [5, 6].includes(args.length)) {
    const [app, root] = args.slice(0, 2).map((s) => realpathSync(s));
    const [, , pin, verified, out] = args;
    const { calibrate, summarize } = await import("./calibrate.mjs");
    const meta = pinned(root, "candidate.json", pin),
      check = pinned(root, "verified.json", verified);
    assert.ok(
      meta.files["profile.mjs"],
      "regenerate a batch candidate with adaptive support",
    );
    const module = local(app, check.module);
    const guard = () => {
      assert.equal(check.candidate, pin);
      assert.equal(
        sha(read(local(app, meta.file))),
        meta.before,
        "baseline drift",
      );
      assert.equal(
        sha(read(module)),
        check.compiled,
        "compiled baseline drift",
      );
      inputs(root, meta);
      for (const { name } of meta.models)
        for (const [field, value] of Object.entries(binaries(root, name)))
          assert.equal(check.results[name][field], value, "binary drift");
    };
    guard();
    const calibration = [];
    const { sample, check: checkControl } = await import("./controls.mjs");
    const target = args[5] ?? null;
    const report = calibrate(
      root,
      module,
      meta.models,
      pin,
      verified,
      (machine, source) => {
        const s = sample();
        checkControl(machine, source, target, s);
        calibration.push(s);
      },
    );
    guard();
    const rules = summarize(report);
    return { rules, profile: put(out, report), calibration };
  }
  if (mode === "inspect" && args.length === 2) {
    const file = local(realpathSync(args[0]), args[1]);
    const bytes = read(file, 2097152);
    return {
      source: sha(bytes),
      ...(await inspectBoundaries(bytes.toString())),
    };
  }
  if (["generate", "batch"].includes(mode) && args.length >= 4)
    return generate(
      realpathSync(args[0]),
      args[1],
      resolve(args[2]),
      args.slice(3),
      mode === "batch",
    );
  if (
    ["build", "apply", "rollback"].includes(mode) &&
    args.length === (mode === "rollback" ? 3 : 4)
  ) {
    const [app, root] = args.slice(0, 2).map((s) => realpathSync(s));
    return mode === "build"
      ? build(app, root, args[2], args[3])
      : patch(app, root, args[2], args[3], mode === "rollback");
  }
  throw Error(
    "Usage: rustbucket-implement capture-start DIR EVIDENCE PIN --opt-in-{rehearsal,production} | capture-run DIR SESSION_PIN JOB -- COMMAND [ARG...] | capture-stop DIR SESSION_PIN | economics EVIDENCE PIN CAPTURE PIN COSTS PIN | audit-economics REPORT PIN EVIDENCE PIN CAPTURE PIN COSTS PIN | check-environment | qualify-controlled ADAPTER WORKSPACE NEW_DIR TARGET --dedicated | qualify ADAPTER WORKSPACE NEW_DIR | audit-qualification EVIDENCE PIN | inspect APP FILE | generate|batch APP FILE NEW_DIRECTORY EXPORT... | build APP DIR PIN ORIGINAL_MODULE | apply APP DIR PIN VERIFIED_PIN | rollback APP DIR PIN | calibrate APP DIR PIN VERIFIED_PIN NEW_PROFILE | audit-profile PROFILE PROFILE_PIN | plan-route DIR PIN VERIFIED_PIN PROFILE PROFILE_PIN [TRACE TRACE_PIN]",
  );
}
try {
  const result = await main();
  if (result !== undefined) console.log(JSON.stringify(result));
} catch (e) {
  console.error(e.message.slice(0, 1200));
  process.exitCode = 1;
}
