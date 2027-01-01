import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { json, path, save, environment } from "./sql.mjs";
for (const mode of ["lazy", "adaptive"]) {
  const env = environment(mode, path("probe-" + mode + ".jsonl"));
  const script = `const assert=require("node:assert/strict"), utils=require("./dist/cjs/utils.js");
 for(const s of ["a\\ud800 b", "界".repeat(400000)," ", "a\\nb", "a  b".repeat(150000)]){
 assert.equal(utils.equalizeWhitespace(s),s.replace(/\\s+/gu," "));
 assert.equal(utils.isMultiline(s),s.includes("\\n"));
 }`;
  const child = spawnSync(process.execPath, ["-e", script], {
    cwd: path("app"),
    env,
  });
  assert.equal(child.status, 0, child.stderr.toString());
  for (const row of Object.values(json("probe-" + mode + ".jsonl")))
    assert.equal(row.fallback, 2);
  if (mode === "adaptive") {
    for (const key of [
      "RB_CANDIDATE_PIN",
      "RB_VERIFIED_PIN",
      "RB_PROFILE_PIN",
    ]) {
      const failure = spawnSync(process.execPath, ["-e", "process.exit(0)"], {
        cwd: path("app"),
        env: { ...env, [key]: "0".repeat(64) },
      });
      assert.equal(failure.status, 1);
      assert.match(failure.stderr.toString(), /digest mismatch/);
    }
  }
}
Object.assign(process.env, {
  RB_BATCH_MODE: "adaptive",
  RB_CANDIDATE_PIN: json("distance.json").candidate,
  RB_VERIFIED_PIN: json("distancecheck.json").verified,
  RB_PROFILE_PIN: json("distance-pin.json").profile,
  RB_PROFILE_FILE: path("distance-profile.json"),
});
const { stats, disable } = await import(
  pathToFileURL(path("distance/route.mjs"))
);
const { editDistance } = await import(
  pathToFileURL(path("doc/dist/utils-common.js"))
);
const hook =
  globalThis[Symbol.for(json("distance/candidate.json").models[0].key)];
const history = [];
const threshold = json("distance-pin.json").rules.editDistance.threshold;
for (const n of [16, 96, 160, 224, 256, 48]) {
  const query = "A".repeat(n);
  const names = Array.from(
    { length: 64 },
    (_, i) => "a".repeat(i % n) + "B".repeat(n - (i % n)),
  );
  const prior = stats.editDistance.calls;
  assert.deepEqual(
    [...hook(names, query)],
    names.map((s) => [s, editDistance(query, s)]),
  );
  assert.equal(
    stats.editDistance.calls - prior,
    Number(threshold !== null && 64 * n * n >= threshold),
  );
  history.push({ n, ...stats.editDistance });
}
disable();
assert.equal(
  globalThis[Symbol.for(json("distance/candidate.json").models[0].key)],
  undefined,
);
save("probes.json", { history, badPinsRejected: 3, disabled: true });
