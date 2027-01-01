import assert from "node:assert/strict";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { read, local } from "../opportunity/scan.mjs";
import { activate, digest } from "./profile.mjs";
import { power } from "../decision/system.mjs";
function pinned(file, pin) {
  const bytes = read(file, 2097152);
  assert.equal(digest(bytes), pin, "wrong pin for " + file);
  return bytes.toString("utf8");
}
export function choose(profile, models, rows, profilePin) {
  const rules = activate(profile, profile.candidate, profile.verified, models);
  const active = models.filter((m) => rules.get(m.name).threshold !== null);
  if (rows === null)
    return {
      mode: active.length ? "observe" : "original",
      exports: active.map((m) => m.name),
    };
  assert.ok(rows.length > 0 && rows.length <= 256);
  const selected = new Set();
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), models.map((m) => m.name).sort());
    for (const { name } of models) {
      const state = row[name],
        threshold = rules.get(name).threshold;
      assert.ok(
        state.mode === "observe" &&
          state.profile === profilePin &&
          !state.disabled &&
          !state.unavailable &&
          state.native === 0 &&
          state.calls === 0 &&
          state.loads === 0,
        "invalid observation",
      );
      for (const key of ["work", "projected"])
        assert.ok(Number.isSafeInteger(state[key]) && state[key] >= 0);
      assert.ok(state.projected <= state.work);
      if (threshold === null) assert.equal(state.projected, 0);
      // Do not pool costs across workers. Each process must pay for its own addon.
      else if (state.projected >= threshold) selected.add(name);
    }
  }
  return {
    mode: selected.size ? "workload" : "original",
    exports: models.filter((m) => selected.has(m.name)).map((m) => m.name),
  };
}
export function planRoute([
  dir,
  candidate,
  verified,
  file,
  profilePin,
  trace,
  tracePin,
]) {
  const root = realpathSync(dir);
  const meta = JSON.parse(pinned(local(root, "candidate.json"), candidate));
  const receipt = JSON.parse(pinned(local(root, "verified.json"), verified));
  assert.equal(receipt.candidate, candidate);
  const profile = JSON.parse(pinned(file, profilePin));
  assert.equal(profile.candidate, candidate);
  assert.equal(profile.verified, verified);
  assert.equal(profile.power, power(), "power source changed");
  assert.equal(
    meta.files["profile.mjs"],
    digest(read(new URL("./profile.mjs", import.meta.url))),
    "regenerate with workload support",
  );
  for (const f of ["route.mjs", "profile.mjs", "kernels.mjs"])
    pinned(local(root, f), meta.files[f]);
  const observations =
    trace === undefined
      ? null
      : pinned(trace, tracePin)
          .trim()
          .split("\n")
          .map((s) => JSON.parse(s));
  const decision = choose(profile, meta.models, observations, profilePin);
  const enabled = decision.mode !== "original";
  return {
    schema: "rustbucket/launch-plan-v1",
    ...decision,
    candidate,
    verified,
    profile: profilePin,
    observation: tracePin ?? null,
    nodeOptions: enabled
      ? ["--import=" + pathToFileURL(join(root, "route.mjs"))]
      : [],
    env: enabled
      ? {
          RB_BATCH_MODE: decision.mode,
          RB_CANDIDATE_PIN: candidate,
          RB_VERIFIED_PIN: verified,
          RB_PROFILE_FILE: realpathSync(file),
          RB_PROFILE_PIN: profilePin,
          RB_WORKLOAD_EXPORTS: JSON.stringify(decision.exports),
        }
      : {},
  };
}
