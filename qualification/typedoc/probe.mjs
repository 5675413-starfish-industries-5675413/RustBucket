import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const { Options } = await import(pathToFileURL(resolve("dist/index.js")));
const { getSimilarValues, editDistance } = await import(
  pathToFileURL(resolve("dist/utils-common.js"))
);
const options = new Options();
const names = options.getDeclarations().map((x) => x.name);
const outputs = [];
const candidate = process.argv[2] === "adoption";
const bridge = candidate ? await import("./bridge.mjs") : null;
for (const name of names) {
  const q = name.slice(0, -1);
  const result = options.getSimilarOptions(q);
  assert.ok(result.includes(name));
  outputs.push(result);
}
const alphabet = [
  "",
  "a",
  "A",
  "Z",
  "xY",
  "\x00",
  "123",
  "ß",
  "😀",
  "\ud800",
  "é",
];
const vectors = [
  ...alphabet,
  ...Array.from({ length: 128 }, (_, i) => String.fromCharCode(i)),
  "a".repeat(256),
  "b".repeat(257),
];
for (const q of vectors) {
  for (const list of [
    [],
    vectors.slice(0, 139),
    vectors.slice(11, 139),
    ["A", "a", "A", "a"],
    q === "" ? Array(4097).fill("z") : ["", "Z", "ß", "🎉"],
  ]) {
    const scores = list.map((v) => editDistance(q, v));
    const min = Math.min(...scores);
    const expected = [0, 1, 2].flatMap((n) =>
      list.filter((v, i) => scores[i] === min + n),
    );
    const result = getSimilarValues(list.values(), q);
    assert.deepEqual(result, expected);
    outputs.push(result);
  }
}
let rollback = null;
if (bridge) {
  assert.ok(
    bridge.counts.fallback > 0 && bridge.counts.requests > names.length,
  );
  const before = bridge.counts.batches;
  assert.equal(bridge.disable().owner, "typescript");
  assert.equal(
    bridge.enable([
      { input: { values: ["a"], query: "a" }, expected: { scores: [9] } },
    ]).reason,
    "verification-failed",
  );
  assert.deepEqual(options.getSimilarOptions("entryPints"), ["entryPoints"]);
  assert.equal(bridge.counts.batches, before);
  assert.equal(bridge.enable().owner, "rust");
  assert.deepEqual(options.getSimilarOptions("entryPints"), ["entryPoints"]);
  assert.equal(bridge.counts.batches, before + 2);
  assert.equal(bridge.disable().owner, "typescript");
  assert.deepEqual(options.getSimilarOptions("entryPints"), ["entryPoints"]);
  assert.equal(bridge.counts.batches, before + 2);
  rollback = "verified";
}
console.log(
  JSON.stringify({
    checks: outputs.length,
    sha256: createHash("sha256").update(JSON.stringify(outputs)).digest("hex"),
    rollback,
  }),
);
