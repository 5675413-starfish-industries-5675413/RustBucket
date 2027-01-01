import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const [out, baseline, patched] = process.argv.slice(2).map((x) => resolve(x));
const load = (file) => import(pathToFileURL(file));
const source = await load(baseline),
  target = await load(patched);
const { candidate, verified } = JSON.parse(
  readFileSync(join(out, "pins.json")),
);
Object.assign(process.env, {
  RB_BATCH_MODE: "auto",
  RB_CANDIDATE_PIN: candidate,
  RB_VERIFIED_PIN: verified,
});
const { disable, stats } = await load(join(out, "bundle/route.mjs"));
const state = stats.editDistance;
let checks = 0;
function check(values, q) {
  let consumed = 0;
  function* list() {
    for (const s of values) {
      consumed++;
      yield s;
    }
  }
  assert.deepEqual(
    target.getSimilarValues(list(), q),
    source.getSimilarValues(values, q),
  );
  assert.equal(consumed, values.length);
  checks++;
}
check(["a", "a", "b", "A", ""], "a");
assert.equal(state.loads, 0);
check(["a".repeat(256)], "b".repeat(256));
assert.equal(state.loads, 1);
for (const n of [0, 1, 63, 64, 65, 127, 128, 129, 4097]) {
  const values = Array.from(
    { length: n },
    (_, i) => ["abc", "ABC", "", "ð", "😁", "\ud800", "\0", "c", "abc"][i % 9],
  );
  for (const query of ["a", "ABC", "\ud800", "", "中"]) check(values, query);
}
check(["a", "x".repeat(257), "a"], "x");
check(["a"], "q".repeat(257));
assert.ok(state.fallback > 0);
assert.equal(state.unavailable, false);
disable();
const before = JSON.stringify(state);
check(["z", "ZZ", "z"], "z");
assert.equal(JSON.stringify(state), before);
console.log(JSON.stringify({ checks, state }));
