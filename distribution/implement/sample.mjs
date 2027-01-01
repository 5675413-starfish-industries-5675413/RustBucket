import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { digest } from "./profile.mjs";
import { readFileSync } from "node:fs";
const [root, module, name, phase, units, block, arm] = process.argv.slice(2);
const size = Number(units);
const meta = JSON.parse(readFileSync(join(root, "candidate.json")));
const model = meta.models.find((m) => m.name === name);
const original = (await import(pathToFileURL(module)))[name];
assert.equal(typeof original, "function");
const { stats } = await import(pathToFileURL(join(root, "route.mjs")));
const hook = globalThis[Symbol.for(model.key)];
const score = model.kind === "distance";
const native = arm === "native";
let seed = Number(block) + 1 + (phase === "train" ? 0 : 1000);
const next = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0);
const word = (n) =>
  Array.from({ length: n }, () =>
    String.fromCharCode(65 + ((next() >>> 16) % 26)),
  ).join("");
function fixture() {
  if (score) {
    const n = Math.sqrt(size / 64);
    return [Array.from({ length: 64 }, () => word(n)), word(n)];
  }
  if (model.kind === "numeric")
    return [Array.from({ length: size }, () => next() / 65536 - 32768)];
  if (model.kind === "dedent") {
    const line = "    " + word(12) + (phase === "train" ? "\n" : "\r\n");
    return [line.repeat(Math.ceil(size / line.length)).slice(0, size)];
  }
  // A long SQL keyword can contain one whitespace run, unlike prose.
  if (phase === "holdout" && Number(block) < 2)
    return [word(5) + " ".repeat(size - 7) + word(2)];
  const token = word(5) + (phase === "train" ? "  " : "\t ") + word(3) + " ";
  return [
    token.repeat(Math.ceil(size / token.length)).slice(0, size - 1) +
      (Number(block) % 2 ? "\n" : " "),
  ];
}
const args = fixture();
const input = digest(JSON.stringify(args));
const start = process.hrtime.bigint();
const output = score
  ? Array.from(hook(...args))
  : native
    ? hook(...args)
    : original(...args);
const ns = Number(process.hrtime.bigint() - start);
assert.notEqual(output, undefined);
const { calls, unavailable, loads, fallback } = stats[name];
assert.ok(!unavailable && !fallback && loads === Number(native));
console.log(
  JSON.stringify({ input, output: digest(JSON.stringify(output)), calls, ns }),
);
