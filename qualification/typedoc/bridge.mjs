import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";
const project = process.env.RB_PROJECT;
const load = (name) => import(pathToFileURL(join(project, name)));
const { scoreOptions } = await load("batch.mjs");
const { split, merge } = await load("helpers.mjs");
const { createBinding } = await load("generated/index.mjs");
const { activation } = JSON.parse(readFileSync(join(project, "fixtures.json")));
const binding = createBinding(scoreOptions);
const key = Symbol.for("rustbucket.typedoc.v1");
export const counts = { requests: 0, batches: 0, fallback: 0 };
const allowed = (value) =>
  typeof value === "string" &&
  value.length <= 256 &&
  /^[\x00-\x7f]*$/.test(value);
function score(values, query) {
  if (
    values.length === 0 ||
    values.length > 4096 ||
    !allowed(query) ||
    !values.every(allowed)
  ) {
    counts.fallback++;
    return undefined;
  }
  counts.requests++;
  try {
    const parts = split({ query, values }, 64).map((input) => {
      const result = binding.call(input);
      counts.batches++;
      assert.equal(result.scores.length, input.values.length);
      assert.ok(
        result.scores.every((x) => Number.isInteger(x) && x >= 0 && x <= 512),
      );
      return result;
    });
    return merge(parts).scores;
  } catch (error) {
    disable();
    throw error;
  }
}
export function disable() {
  if (globalThis[key] === score) delete globalThis[key];
  return binding.disable();
}
export function enable(cases = activation) {
  assert.ok(!(key in globalThis), "scorer already owned");
  const state = binding.enable(cases);
  if (state.owner === "rust")
    Object.defineProperty(globalThis, key, {
      value: score,
      configurable: true,
    });
  return state;
}
assert.equal(enable().owner, "rust");
process.on("exit", () => {
  if (counts.requests || counts.fallback)
    appendFileSync(
      process.env.RB_TRACE,
      JSON.stringify({ ...counts, ...binding.status() }) + "\n",
    );
});
