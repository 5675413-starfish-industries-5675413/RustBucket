import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { sha, hash } from "./decision/protocol.mjs";
import { read, json, local, snapshot, inspect } from "./opportunity/scan.mjs";
import {
  compare,
  propose,
  qualify,
  continuity,
  validateRecipe,
} from "./orchestration.mjs";
const here = import.meta.dirname;
const tool = () =>
  hash(
    ["orchestrate.mjs", "orchestration.mjs"].map((f) =>
      read(join(here, f))
        .toString()
        .replace(/^#!\/usr\/bin\/env node\n/, ""),
    ),
  );
function call(file, ...args) {
  const result = execFileSync(process.execPath, [file, ...args], {
    timeout: 1200000,
    maxBuffer: 8388608,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return result ? JSON.parse(result) : null;
}
const opportunity = (...args) =>
  call(join(here, "opportunity/cli.mjs"), ...args);
function write(file, value) {
  const data = JSON.stringify(value) + "\n";
  writeFileSync(file, data, { flag: "wx", mode: 0o600 });
  return sha(data);
}
function validate(out, r) {
  assert.equal(r.schema, "rustbucket/journey-v1");
  assert.equal(r.tool, tool(), "orchestrator drift");
  const { recipe, profiles, stages, decision, binding } = r;
  assert.deepEqual(Object.keys(r.inputs).sort(), validateRecipe(recipe).sort());
  const library = local(out, "library/scan.json");
  assert.equal(sha(read(library)), r.library);
  const scan = json(library);
  const get = (file) => json(local(out, file));
  const blind = get("blind/manifest.json"),
    reviewed = get("reviewed/manifest.json");
  opportunity("audit", join(out, "blind"), profiles.blind);
  const id = r.proposal.candidate.id;
  const link = opportunity(
    "link",
    join(out, "reviewed"),
    profiles.reviewed,
    id,
    join(out, "benchmark/evidence"),
    decision.indexSha256,
  );
  assert.deepEqual(decision, link);
  assert.deepEqual(propose(recipe, scan, get("blind/report.json")), r.proposal);
  assert.deepEqual(get("proposal.json"), r.proposal);
  assert.equal(
    propose(recipe, scan, get("reviewed/report.json")).candidate.id,
    id,
  );
  continuity(recipe, blind, reviewed);
  assert.equal(reviewed.sources[recipe.target.fixtures], r.fixtures);
  assert.equal(reviewed.sources["generated/native.node"], binding.sha256);
  assert.equal(
    reviewed.sources["generated/src/component.rs"],
    r.inputs["component.rs"],
  );
  assert.equal(reviewed.sources["generated/build.json"], r.build);
  for (const stage of ["baseline", "adoption", "rollback"]) {
    assert.deepEqual(stages[stage], get(stage + ".json"));
    compare(stages.baseline, stages[stage], stage);
  }
  assert.ok(!existsSync(join(out, "invalid.json")));
  return {
    status: "audited",
    application: recipe.application,
    candidate: id,
    decision: decision.decision,
    launches: decision.launches,
    nativeCalls: stages.adoption.nativeCalls,
    restored: true,
    productionCutover: false,
  };
}
function audit(directory, pin) {
  const out = realpathSync(directory);
  const data = read(local(out, "journey.json"));
  assert.equal(sha(data), pin, "journey pin mismatch");
  return { ...validate(out, JSON.parse(data)), indexSha256: pin };
}
async function run(dir, app, out) {
  const recipe = json(local(dir, "recipe.json"));
  const files = validateRecipe(recipe);
  const inputs = snapshot(dir, files);
  const library = local(app, recipe.library);
  const project = join(out, "project");
  const evidence = join(out, "evidence");
  mkdirSync(evidence);
  const dest = (file) => join(evidence, file);
  const { indexSha256: libraryPin } = opportunity(
    "scan",
    library,
    dest("library"),
  );
  const scan = json(dest("library/scan.json"));
  const verify = (stage) => {
    const result = call(local(dir, "verify.mjs"), stage, app, project);
    write(dest(stage + ".json"), result);
    compare(stage === "baseline" ? result : baseline, result, stage);
    return result;
  };
  const baseline = verify("baseline");
  assert.deepEqual(await inspect(library), scan, "baseline source drift");
  call(local(dir, "prepare.mjs"), app, project);
  assert.equal(realpathSync(project), project);
  const initial = json(local(project, "blind.json"));
  assert.deepEqual(initial.targets, []);
  const fixture = () => sha(read(local(project, recipe.target.fixtures)));
  const fixtures = fixture();
  const calibration = join(out, "calibration");
  opportunity("calibrate", calibration);
  const profile = (name) =>
    opportunity(
      "profile",
      local(project, name + ".json"),
      dest(name),
      calibration,
    );
  const blind = profile("blind");
  const proposal = propose(recipe, scan, json(dest("blind/report.json")));
  write(dest("proposal.json"), proposal);
  const id = proposal.candidate.id;
  const generated = join(out, "binding");
  const bind = join(here, "../dist/scripts/bind-migration.js");
  const args = [
    local(dir, "contract.ts"),
    local(dir, "component.rs"),
    generated,
  ];
  const contract = call(bind, "generate", ...args);
  assert.equal(contract.name, recipe.target.name);
  const binding = call(join(generated, "build.mjs"));
  assert.equal(call(bind, "check", ...args).identity, binding.identity);
  const manifest = json(join(generated, "manifest.json"));
  const build = sha(read(join(generated, "build.json")));
  for (const f of [
    "manifest.json",
    "build.json",
    "native.node",
    ...Object.keys(manifest.files),
  ]) {
    const to = join(project, "generated", f);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(local(generated, f), to);
  }
  write(join(project, "reviewed.json"), {
    ...initial,
    targets: [recipe.target],
  });
  assert.equal(fixture(), fixtures);
  const reviewed = profile("reviewed");
  assert.deepEqual(reviewed.ready, [id], "no reviewed plan");
  const meta = json(dest("reviewed/manifest.json"));
  continuity(recipe, json(dest("blind/manifest.json")), meta);
  assert.equal(
    propose(recipe, scan, json(dest("reviewed/report.json"))).candidate.id,
    id,
  );
  const decision = opportunity(
    "bench",
    dest("reviewed"),
    reviewed.indexSha256,
    id,
    project,
    dest("benchmark"),
  );
  const guard = async () => {
    assert.deepEqual(
      snapshot(project, Object.keys(meta.sources)),
      meta.sources,
    );
    assert.deepEqual(snapshot(dir, files), inputs);
    assert.deepEqual(await inspect(library), scan, "application source drift");
  };
  await guard();
  const stages = { baseline, ...qualify(verify) };
  await guard();
  const record = {
    schema: "rustbucket/journey-v1",
    tool: tool(),
    recipe,
    inputs,
    library: libraryPin,
    fixtures,
    proposal,
    profiles: { blind: blind.indexSha256, reviewed: reviewed.indexSha256 },
    binding,
    build,
    decision,
    stages,
  };
  const pin = write(dest("journey.json"), record);
  return audit(evidence, pin);
}
async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "audit" && args.length === 2) return audit(...args);
  if (mode !== "run" || args.length !== 3)
    throw Error(
      "Usage: rustbucket-migrate run RECIPE_DIRECTORY DISPOSABLE_APP NEW_DIRECTORY | audit EVIDENCE JOURNEY_SHA256",
    );
  const [dir, app] = args.slice(0, 2).map((x) => realpathSync(x));
  const out = join(
    realpathSync(dirname(resolve(args[2]))),
    resolve(args[2]).split(sep).at(-1),
  );
  for (const root of [dir, app])
    assert.ok(!out.startsWith(root + sep), "choose separate workspace");
  mkdirSync(out, { mode: 0o700 });
  try {
    return await run(dir, app, out);
  } catch (error) {
    write(
      join(
        out,
        existsSync(join(out, "evidence"))
          ? "evidence/invalid.json"
          : "invalid.json",
      ),
      { error: error.message.slice(0, 1200) },
    );
    throw error;
  }
}
try {
  console.log(JSON.stringify(await main()));
} catch (error) {
  console.error(error.message.slice(0, 1500));
  process.exitCode = 1;
}
