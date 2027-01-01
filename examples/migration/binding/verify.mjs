import assert from "node:assert/strict";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { binding } from "./consumer.mjs";
import { createBinding } from "./generated/index.mjs";
import { summarize } from "./original.js";

const r = (value, extra = {}) => ({
  label: "Δ\0💡",
  active: true,
  value,
  ...extra,
});
const first = r(1.25),
  second = r(2, { note: null }),
  third = r(3, { note: "ok" });
const input = {
  readings: [first, second, third, r(100, { active: false }), r(-5)],
  minValue: 0,
  calibration: [
    -0,
    null,
    Number.MIN_VALUE,
    Number.MAX_VALUE,
    1 + Number.EPSILON,
  ],
};
const expected = {
  selected: [first, second, third],
  total: 6.25,
  calibration: input.calibration,
};
const cases = [
  { input, expected },
  {
    input: { readings: [], minValue: 1 },
    expected: { selected: [], total: 0 },
  },
];
const owners = [binding.status().owner];
assert.deepEqual(binding.call(input), expected);
assert.equal(binding.enable([]).reason, "verification-failed");
assert.equal(
  binding.enable([{ input, expected: { ...expected, total: 0 } }]).reason,
  "verification-failed",
);
const wrong = createBinding(() => ({ ...expected, total: 1 }));
assert.equal(wrong.enable(cases).owner, "typescript");

const artifact = new URL("./generated/native.node", import.meta.url);
const moved = new URL("./generated/held.node", import.meta.url);
renameSync(artifact, moved);
try {
  assert.equal(binding.enable(cases).reason, "artifact-unavailable");
  assert.deepEqual(binding.call(input), expected);
} finally {
  renameSync(moved, artifact);
}
for (const file of ["build.json", "src/component.rs"]) {
  const path = new URL("./generated/" + file, import.meta.url);
  const bytes = readFileSync(path);
  try {
    writeFileSync(path, file === "build.json" ? "{}" : "// changed");
    assert.equal(binding.enable(cases).reason, "artifact-unavailable");
  } finally {
    writeFileSync(path, bytes);
  }
}
assert.deepEqual(binding.enable(cases), {
  owner: "rust",
  checked: 2,
  reason: "verified",
});
owners.push(binding.status().owner);
const result = binding.call(input);
assert.deepEqual(result, expected);
assert.notEqual(result.selected[0], first);
assert.ok(Object.is(result.calibration[0], -0));
assert.ok(!Object.hasOwn(result.selected[0], "note"));
assert.equal(result.selected[1].note, null);
let comparisons = 0;
for (let i = 0; i < 256; i++) {
  const request = {
    readings: Array.from({ length: i % 23 }, (_, j) =>
      r((i - j) / 8, {
        active: j % 3 !== 0,
        ...(j % 2 ? { note: j % 5 ? "é" : null } : {}),
      }),
    ),
    minValue: (i - 10) / 8,
  };
  assert.deepEqual(binding.call(request), summarize(request));
  comparisons++;
}
let accessed = false;
const invalid = [
  { readings: [] },
  { ...input, extra: 0 },
  { ...input, minValue: "1" },
  { ...input, minValue: NaN },
  { ...input, minValue: Infinity },
  { ...input, calibration: undefined },
  { ...input, calibration: null },
  { ...input, readings: [r(1, { label: "\ud800" })] },
  { ...input, readings: [r(2, { note: undefined })] },
  { ...input, readings: [first, first] },
  { ...input, readings: new Array(2) },
  { ...input, calibration: new Array(65537).fill(1) },
  { ...input, readings: [r(3, { label: "a".repeat(1048577) })] },
  {
    ...input,
    get minValue() {
      accessed = true;
      return 0;
    },
  },
  new Proxy(input, {
    get() {
      accessed = true;
      throw new Error("unexpected getter");
    },
  }),
];
for (const bad of invalid)
  assert.throws(() => binding.call(bad), /Outside binding contract/);
assert.equal(accessed, false);
assert.equal(binding.status().owner, "rust");
owners.push(binding.disable().owner);
assert.deepEqual(owners, ["typescript", "rust", "typescript"]);
assert.deepEqual(binding.call(input), expected);
let originalCalls = 0;
const guarded = createBinding((x) => {
  originalCalls++;
  return summarize(x);
});
for (const [readings, pattern] of [
  [[r(1, { label: "" })], /empty label/],
  [[r(Number.MAX_VALUE), r(Number.MAX_VALUE)], /non-finite output/],
]) {
  assert.equal(guarded.enable(cases).owner, "rust");
  const before = originalCalls;
  assert.throws(() => guarded.call({ readings, minValue: 0 }), pattern);
  assert.equal(originalCalls, before, "failed live invocation was replayed");
  assert.equal(guarded.status().reason, "native-failed");
  assert.deepEqual(guarded.call(input), expected);
  assert.equal(originalCalls, before + 1);
}
console.log(
  JSON.stringify({
    schema: "rustbucket/binding-example-v1",
    owners,
    comparisons,
    invalidInputs: invalid.length,
    nativeFailures: 2,
    replays: 0,
    artifactChecks: 3,
  }),
);
