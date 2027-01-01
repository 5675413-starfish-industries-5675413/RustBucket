import { createRequire } from "node:module";
import { matchesWhere as original } from "../lib/matches-where.js";
import { prepare, compile } from "./build/plan.js";
import { variant } from "./variant.mjs";
const native =
  variant === "batch" ? createRequire(import.meta.url)("./matcher.node") : null;
let scans = 0,
  batches = 0;
export const count = () => scans;
export const nativeCalls = () => batches;
export function select(rows, query) {
  const plan = prepare(query, original);
  scans++;
  if (!plan.length) return rows.slice();
  if (!native) return rows.filter(compile(plan));
  const result = [];
  // Bound both the index buffer and lifetime of temporary Neon handles.
  for (let start = 0; start < rows.length; start += 4096) {
    const indices = native.select(rows, start, plan);
    batches++;
    for (const i of indices) result.push(rows[i]);
  }
  return result;
}
export const matchesWhere = (row, query) => select([row], query).length === 1;
