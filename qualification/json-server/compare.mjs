import assert from "node:assert/strict";
import { matchesWhere as original } from "../lib/matches-where.js";
import { matchesWhere as replacement, count } from "./matcher.mjs";
const values = [
  null,
  false,
  true,
  0,
  -0,
  1,
  -3.5,
  1e23,
  "",
  "0",
  "01",
  "0x10",
  "20",
  " 2 ",
  "a",
  "B",
  "Aa",
  "\ud800",
  "\udfff",
  "💡",
  "\ue000",
  "İ",
  "ΟΣ",
  [],
  [1],
  ["A", "b"],
  {},
  { n: 1 },
];
const operators = [
  "lt",
  "lte",
  "gt",
  "gte",
  "eq",
  "ne",
  "in",
  "contains",
  "startsWith",
  "endsWith",
];
let checked = 0;
function check(row, query) {
  const expected = original(row, query);
  assert.equal(
    replacement(row, query),
    expected,
    JSON.stringify({ row, query }),
  );
  checked++;
}
for (const field of values)
  for (const operand of values) {
    for (const op of operators) check({ field }, { field: { [op]: operand } });
    check({ field }, { field: { gte: operand, lt: 3, ne: false } });
    check(
      { field },
      {
        or: [{ field: { eq: operand } }, { field: { in: [2, field] } }],
        missing: { a: { eq: 0 } },
      },
    );
    check(
      { child: { field } },
      {
        child: { field: { lte: operand } },
        or: [null, { child: { field: { ne: 0 } } }],
      },
    );
  }
for (const q of [
  {},
  { or: [] },
  { or: 42 },
  { or: [1, null, {}] },
  { missing: { ne: 0 } },
  { v: 1 },
  { v: { other: 3 } },
  { v: { other: 1, eq: 2 } },
  { v: { in: [] } },
  [],
  [{}],
  { constructor: { ne: null } },
  { "\ud800": { eq: 1 } },
])
  check({ v: 2, "\ud800": 1 }, q);
let query = { v: { eq: 2 } };
for (let i = 0; i < 500; i++) query = { or: [query] };
check({ v: 2 }, query);
assert.equal(count(), checked);
console.log(JSON.stringify({ checked, nativeCalls: count() }));
