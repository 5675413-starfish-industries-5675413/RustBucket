// Executed in a new Node process for every installation and fallback scenario.
import assert from "node:assert/strict";
let loads = 0;
const dlopen = process.dlopen;
process.dlopen = function (...args) {
  loads++;
  return Reflect.apply(dlopen, this, args);
};
const { binding } = await import("./consumer.mjs");
const input = {
  readings: [{ label: "Δ", active: true, value: 1.5, note: null }],
  minValue: 1,
  calibration: [null, -0],
};
const expected = {
  selected: [{ label: "Δ", active: true, value: 1.5, note: null }],
  total: 1.5,
  calibration: [null, -0],
};
const owners = [binding.status().owner];
assert.deepEqual(binding.call(input), expected);
assert.equal(loads, 0);
const status = binding.enable([{ input, expected }]);
owners.push(status.owner);
assert.deepEqual(binding.call(input), expected);
owners.push(binding.disable().owner);
assert.deepEqual(binding.call(input), expected);
if (process.argv[2] === "enabled") {
  assert.equal(status.reason, "verified");
  assert.equal(
    binding.enable([{ input, expected: { ...expected, total: 0 } }]).reason,
    "verification-failed",
  );
  assert.equal(binding.status().owner, "typescript");
} else {
  assert.deepEqual(owners, ["typescript", "typescript", "typescript"]);
}
console.log(JSON.stringify({ owners, reason: status.reason, loads }));
