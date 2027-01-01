import assert from "node:assert/strict";
import { matchesWhere } from "../lib/matches-where.js";
import { select, nativeCalls } from "./matcher.mjs";
import { variant } from "./variant.mjs";
const shared = { n: 1 };
const values = [
  null,
  undefined,
  shared,
  { n: 1 },
  false,
  true,
  0,
  3,
  1e100,
  "3",
  "💡",
  "\ud800",
  "ΟΣ",
  "İ",
  ["2"],
];
const rows = Array.from({ length: 8193 }, (_, i) =>
  Object.freeze({ id: i, v: values[i % values.length] }),
);
Object.freeze(rows);
let deep = { v: { eq: shared } };
for (let i = 0; i < 500; i++) deep = { or: [deep] };
let cases = 0;
for (const where of [
  {},
  { or: [] },
  { v: { eq: shared } },
  { v: { in: [shared, "ΟΣ"] } },
  { v: { gte: "2", lt: 5 } },
  { v: { ne: null } },
  { v: { contains: "\ud800" } },
  { v: { endsWith: "Σ" } },
  { or: [{ v: { n: { eq: 1 } } }, { v: { eq: false } }] },
  { v: { missing: { lt: 4 } } },
  deep,
]) {
  for (const n of [0, 1, 63, 64, 65, 4095, 4096, 4097, 8192, 8193]) {
    const input = rows.slice(0, n);
    const expected = input.filter((row) => matchesWhere(row, where));
    const before = nativeCalls();
    const actual = select(input, where);
    assert.notEqual(actual, input);
    assert.equal(actual.length, expected.length);
    assert.ok(actual.every((r, i) => r === expected[i]));
    assert.equal(
      nativeCalls() - before,
      variant === "batch" && Object.keys(where).length
        ? Math.ceil(n / 4096)
        : 0,
    );
    cases++;
  }
}
console.log(JSON.stringify({ cases, batches: nativeCalls() }));
