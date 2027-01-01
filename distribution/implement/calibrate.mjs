import assert from "node:assert/strict";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { host, repeats, grid, analyze, audit } from "./profile.mjs";
import { power } from "../decision/system.mjs";

export function summarize(profile) {
  return Object.fromEntries(
    [...audit(profile)].map(([name, { threshold, maximum }]) => [
      name,
      { threshold, maximum },
    ]),
  );
}
export function calibrate(
  root,
  module,
  models,
  candidate,
  verified,
  monitor = () => {},
) {
  const environment = host(),
    source = power();
  const entries = [];
  const guard = () => {
    monitor(environment, source);
    assert.deepEqual(host(), environment);
    assert.equal(power(), source, "power source changed during calibration");
  };
  for (const { name, kind } of models) {
    const rows = [];
    for (const phase of ["train", "holdout"]) {
      for (const size of grid(kind)) {
        guard();
        for (let pair = 0; pair < repeats; pair++) {
          const arms = pair % 2 ? ["native", "control"] : ["control", "native"];
          const results = {};
          for (const arm of arms) {
            const env = {
              ...process.env,
              RB_BATCH_MODE: arm === "native" ? "lazy" : "js",
              RB_CANDIDATE_PIN: candidate,
              RB_VERIFIED_PIN: verified,
            };
            delete env.RB_GENERATED_TRACE;
            delete env.NODE_OPTIONS;
            results[arm] = JSON.parse(
              execFileSync(
                process.execPath,
                [
                  join(import.meta.dirname, "sample.mjs"),
                  root,
                  module,
                  name,
                  phase,
                  String(size),
                  String(pair),
                  arm,
                ],
                { encoding: "utf8", timeout: 30000, env },
              ),
            );
          }
          const { control, native } = results;
          assert.equal(control.input, native.input);
          assert.equal(control.calls, 0);
          rows.push({
            phase,
            size,
            pair,
            first: arms[0],
            input: native.input,
            controlHash: control.output,
            nativeHash: native.output,
            control: control.ns,
            native: native.ns,
            calls: native.calls,
          });
        }
      }
    }
    entries.push({ name, kind, rows, rule: analyze(kind, rows) });
  }
  guard();
  return {
    schema: "rustbucket/activation-v1",
    host: environment,
    power: source,
    candidate,
    verified,
    entries,
  };
}
