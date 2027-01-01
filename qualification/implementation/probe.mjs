import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { save, json } from "./common.mjs";
const bundle = process.argv[2];
const load = (name) => import(pathToFileURL(name));
const { disable, stats } = await load(join(bundle, "route.mjs"));
const orig = await load(resolve("../base/dist/utils-common.js")),
  patched = await load(resolve("dist/utils-common.js"));
const inputs = [
  "\ud800<",
  "\udfff?",
  "😀".repeat(8193),
  "&".repeat(32769),
  "",
  "a&<b>?'\\$",
  "\0",
];
for (const name of Object.keys(stats)) {
  const cases = json(join(bundle, name, "cases.json"));
  for (const c of cases)
    assert.equal(patched[name](c.input.text), orig[name](c.input.text));
  for (const text of inputs)
    assert.equal(patched[name](text), orig[name](text));
  assert.equal(stats[name].fallback, 4);
  assert.equal(stats[name].calls, cases.length + 3);
}
const before = structuredClone(stats);
disable();
for (const name of Object.keys(stats))
  for (const text of inputs)
    assert.equal(patched[name](text), orig[name](text));
assert.deepEqual(stats, before);
save(resolve(bundle, "../probe.json"), { stats, disabled: true });
