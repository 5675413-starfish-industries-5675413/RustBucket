// Copied into the reviewed bundle. Loading the module is the explicit opt-in.
import { readFileSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";
const root = import.meta.dirname;
const read = (name) => readFileSync(join(root, name));
const sha = (data) => createHash("sha256").update(data).digest("hex");
const meta = read("candidate.json");
assert.equal(sha(meta), process.env.RB_CANDIDATE_PIN, "untrusted candidate");
const { models, files } = JSON.parse(meta);
assert.equal(sha(read("route.mjs")), files["route.mjs"]);
const verified = read("verified.json");
assert.equal(
  sha(verified),
  process.env.RB_VERIFIED_PIN,
  "untrusted verification",
);
const receipt = JSON.parse(verified);
assert.equal(receipt.candidate, sha(meta));
const owners = [];
export const stats = {};
export function disable() {
  for (const { key, fn, bridge } of owners) {
    if (globalThis[key] === fn) delete globalThis[key];
    bridge.disable();
  }
}
for (const { name, key: token, table } of models) {
  const key = Symbol.for(token);
  assert.ok(!(key in globalThis), "occupied route");
  const prefix = name + "/binding/";
  const checked = receipt.results[name];
  assert.equal(sha(read(prefix + "native.node")), checked.binary);
  assert.equal(sha(read(prefix + "manifest.json")), checked.manifest);
  assert.equal(sha(read(prefix + "build.json")), checked.build);
  for (const [file, digest] of Object.entries(
    JSON.parse(read(prefix + "manifest.json")).files,
  )) {
    assert.equal(sha(read(prefix + file)), digest, "binding source drift");
  }
  assert.equal(
    sha(read(name + "/activation.json")),
    files[name + "/activation.json"],
  );
  const { createBinding } = await import(
    pathToFileURL(join(root, prefix, "index.mjs"))
  );
  const activation = JSON.parse(read(name + "/activation.json"));
  // The actual TypeScript export was checked during qualification. Recheck the
  // small activation sample without importing the host application recursively.
  const map = new Map(table);
  const binding = createBinding(({ text }) => ({
    text: Array.from(text, (c) => map.get(c) ?? c).join(""),
  }));
  assert.equal(binding.enable(activation).owner, "rust");
  const state = (stats[name] = { calls: 0, fallback: 0 });
  function fn(text) {
    if (
      typeof text !== "string" ||
      text.length > 32768 ||
      !text.isWellFormed() ||
      Buffer.byteLength(text) > 32768
    ) {
      state.fallback++;
      return undefined;
    }
    try {
      const result = binding.call({ text });
      state.calls++;
      return result.text;
    } catch (error) {
      disable();
      throw error;
    }
  }
  owners.push({ key, fn, bridge: binding });
}
for (const { key, fn } of owners)
  Object.defineProperty(globalThis, key, { value: fn, configurable: true });
if (process.env.RB_GENERATED_TRACE)
  process.on("exit", () =>
    appendFileSync(
      process.env.RB_GENERATED_TRACE,
      JSON.stringify(stats) + "\n",
    ),
  );
