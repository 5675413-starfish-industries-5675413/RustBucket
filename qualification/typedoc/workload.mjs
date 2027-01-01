import { readFileSync } from "node:fs";
import { scoreOptions } from "./batch.mjs";
import { dedent, escapeHtml } from "./string.js";
const data = JSON.parse(
  readFileSync(new URL("./fixtures.json", import.meta.url)),
).workloads;
const text = '    @example <Options> & "TypeDoc"\n'.repeat(400);
export function run() {
  let sum = 0;
  for (let i = 0; i < 120; i++) {
    for (const w of data)
      sum += scoreOptions(w.input).scores.reduce((a, b) => a + b, 0);
    for (let n = 0; n < 5; n++)
      sum += dedent(text).length + escapeHtml(text).length;
  }
  return sum;
}
