import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [app, bundle, mode] = process.argv.slice(2);
const load = (file) => import(pathToFileURL(file));
const orig = await load(join(app, "original.ts")),
  ported = await load(join(app, "numeric.ts"));
const large = Array.from({ length: 4137 }, (_, i) =>
  i % 2 ? 40.1 : 999999 - i,
);
const names = ["deviations", "energy"];
const run = (values) => {
  for (const name of names)
    assert.deepEqual(ported[name](values), orig[name](values));
};
run(large);
const { disable, stats } = await load(join(bundle, "route.mjs"));
for (const xs of [
  [],
  [0, 1, -1],
  [NaN],
  [Infinity],
  [-1e7],
  new Array(1024),
  new Proxy([40], {}),
  Array(65537).fill(1),
])
  run(xs);
let reads = 0;
const accessor = Array(1024).fill(2);
Object.defineProperty(accessor, 2, {
  get() {
    reads++;
    return 8;
  },
});
run(accessor);
assert.equal(reads, 4);
for (const name of names) assert.equal(stats[name].loads, 0);
run(large);
for (const name of names) {
  const state = stats[name];
  assert.equal(state.fallback, 7);
  if (mode === "missing" && name === "energy") {
    assert.ok(state.unavailable);
    assert.equal(state.js, large.length);
    assert.equal(state.calls, 0);
  } else {
    assert.equal(state.loads, 1);
    assert.equal(state.native, large.length);
    assert.equal(state.calls, 5);
  }
}
disable();
const counts = JSON.stringify(stats);
run(large);
assert.equal(JSON.stringify(stats), counts);
console.log(JSON.stringify(stats));
