import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createBinding } from "./binding/index.mjs";
const data = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const original = (await import(pathToFileURL(resolve(process.argv[2]))))[
  data("export.json")
];
assert.equal(typeof original, "function");
const bridge = createBinding(({ text }) => ({ text: original(text) }));
const activation = data("activation.json");
assert.equal(bridge.enable(activation).owner, "rust");
const cases = data("cases.json");
for (const [i, { input, expected }] of cases.entries()) {
  const result = original(input.text);
  assert.equal(result, expected.text, "TypeScript mismatch case " + i);
  assert.equal(bridge.call(input).text, result, "native mismatch case " + i);
}
assert.equal(bridge.status().owner, "rust");
assert.throws(() => bridge.call({ text: "a".repeat(32769) }));
assert.equal(bridge.status().reason, "native-failed");
assert.equal(
  bridge.enable([{ input: { text: "" }, expected: { text: "wrong" } }]).owner,
  "typescript",
);
assert.equal(bridge.enable(activation).owner, "rust");
assert.equal(bridge.disable().owner, "typescript");
assert.equal(bridge.call({ text: "\0" }).text, original("\0"));
console.log(
  JSON.stringify({ cases: cases.length, negativeControls: 2, disabled: true }),
);
