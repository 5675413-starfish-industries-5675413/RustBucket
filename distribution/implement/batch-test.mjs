import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createBinding } from "./binding/index.mjs";
import { reference } from "../kernels.mjs";
const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url)));
const name = read("export.json"),
  model = read("../candidate.json").models.find((m) => m.name === name);
const original = (await import(pathToFileURL(resolve(process.argv[2]))))[name];
const distance = model.kind === "distance";
const string = [
  "text",
  "line",
  "dedent",
  "trim",
  "trimStart",
  "trimEnd",
].includes(model.kind);
function baseline({ query, values, text }) {
  if (string) return { value: original(text) };
  if (distance) return { values: values.map((word) => original(query, word)) };
  const value = original(values);
  return model.reduce ? { total: value } : { values: value };
}
const bridge = createBinding(baseline),
  activation = read("activation.json"),
  cases = read("cases.json");
assert.equal(
  bridge.enable(
    activation.map(({ input }) => ({
      input,
      expected: reference(model, input),
    })),
  ).owner,
  "rust",
);
let items = 0;
for (const { input, expected } of cases) {
  const copy = structuredClone(input),
    actual = baseline(input);
  assert.deepEqual(input, copy);
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
  assert.deepEqual(actual, reference(model, input));
  assert.deepEqual(bridge.call(input), actual);
  items += string ? 1 : input.values.length;
}
assert.throws(() =>
  bridge.call(
    string
      ? { text: "x".repeat(1048577) }
      : distance
        ? { query: "é", values: ["a"] }
        : { values: [1e7], ...(model.reduce ? { seed: 0 } : {}) },
  ),
);
if (!string) assert.equal(bridge.status().reason, "native-failed");
assert.equal(
  bridge.enable([{ input: activation[0].input, expected: { values: [999] } }])
    .owner,
  "typescript",
);
assert.equal(bridge.disable().owner, "typescript");
console.log(
  JSON.stringify({
    cases: cases.length,
    items,
    negativeControls: 2,
    disabled: true,
  }),
);
