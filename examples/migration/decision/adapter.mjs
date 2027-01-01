// The same component processes a whole request or one chunk.
export { summarize as original } from "./original.js";
export const prepare = JSON.parse;
export function optimized({ readings, minValue }) {
  const selected = [];
  let total = 0;
  for (const r of readings) {
    if (!r.label) throw Error("empty label");
    if (r.active && r.value >= minValue) {
      selected.push(r);
      total += r.value;
    }
  }
  return { selected, total };
}
export function split({ readings, minValue }, width) {
  const chunks = [];
  for (let i = 0; i < readings.length; i += width)
    chunks.push({ readings: readings.slice(i, i + width), minValue });
  return chunks;
}
export function merge(parts) {
  const selected = [];
  let total = 0;
  for (const p of parts) {
    for (const row of p.selected) selected.push(row);
    total += p.total;
  }
  return { selected, total };
}
