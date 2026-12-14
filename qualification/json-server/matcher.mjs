import { createRequire } from "node:module";
const native = createRequire(import.meta.url)("./matcher.node");
const primitive = (x) => (x !== null && typeof x === "object" ? String(x) : x);
const lower = (value) => String(value).toLowerCase();
let calls = 0;
export const count = () => calls;
export function matchesWhere(row, where) {
  const answer = native.matchesWhere(
    row,
    where,
    Object.keys,
    primitive,
    Number,
    lower,
  );
  calls++;
  return answer;
}
