// Reuse the pinned, previously qualified JSON Server build without changing it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { sha } from "../../distribution/decision/protocol.mjs";
import {
  dataset,
  queries,
  expected,
  digest,
} from "../performance/protocol.mjs";

const root = resolve(process.argv[2], "planned/app"),
  out = resolve(process.argv[3]);
mkdirSync(out);
const sources = [];
for (const [file, pin] of Object.entries({
  "lib/matches-where.js":
    "3e78ad5801f9d2435592d89634028530661e87b775c2f362fcd95f0d998269f3",
  "lib/where-operators.js":
    "8793c9bbcc5222ebe053eac27a4913933a28917ba1e2b7085bb2232b4a9e3bfa",
  "bridge/build/plan.js":
    "cd334d11d65ea09b9507fc9b98eed87389b3d52b97f30353ff90fc2677015351",
})) {
  const bytes = readFileSync(join(root, file));
  assert.equal(sha(bytes), pin, "G6.2 output differs: " + file);
  const dest = file.split("/").at(-1);
  writeFileSync(join(out, dest), bytes);
  sources.push(dest);
}
function save(file, obj) {
  writeFileSync(join(out, file), JSON.stringify(obj) + "\n");
}
save("package.json", { type: "module", private: true });
writeFileSync(
  join(out, "adapter.mjs"),
  `
import {matchesWhere} from "./matches-where.js"
import {prepare,compile} from "./plan.js"
export const original=({rows,where})=>rows.filter(row=>matchesWhere(row,where))
export const optimized=({rows,where})=>rows.filter(compile(prepare(where,matchesWhere)))
export const finish=rows=>rows.map(row=>row.id)
`,
);
const rows = dataset();
const oracles = {
  range: (r) => r.views >= 50 && r.views < 80,
  nested: (r) =>
    (r.author.name === "Sam" || r.views >= 20) && r.title !== "Notes",
};
const workloads = Object.entries(oracles).map(([id, test]) => {
  const matches = rows.filter(test);
  assert.equal(digest(matches), expected[id]);
  return {
    id,
    primary: true,
    items: rows.length,
    repeats: 4,
    input: { rows, where: queries[id] },
    expected: matches.map((r) => r.id),
  };
});
save("fixtures.json", { workloads, activation: [] });
save("plan.json", {
  schema: "rustbucket/decision-v1",
  component: "json-server-filter",
  adapter: "adapter.mjs",
  sources: [...sources, "package.json"],
  fixtures: "fixtures.json",
  binding: null,
  widths: [],
  optimized: true,
  timeoutMs: 30000,
});
