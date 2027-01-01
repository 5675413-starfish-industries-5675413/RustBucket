import { constants, copyFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const project = resolve(process.argv[2]);
function save(name, data) {
  writeFileSync(join(project, name), JSON.stringify(data, null, 2) + "\n", {
    flag: "wx",
  });
}
copyFileSync(
  join(import.meta.dirname, "adapter.mjs"),
  join(project, "decide.mjs"),
  constants.COPYFILE_EXCL,
);
const sample = { label: "A", value: 7, active: true };
const activation = [
  {
    input: { minValue: 7, readings: [sample] },
    expected: { selected: [sample], total: 7 },
  },
  {
    input: { minValue: 8, readings: [sample] },
    expected: { selected: [], total: 0 },
  },
];
function workload(id, items, repeats, minValue) {
  const readings = Array.from({ length: items }, (_, i) => ({
    label: "device-" + i,
    value: i % 100,
    active: i % 3 !== 0,
  }));
  // Independent index-based oracle. No import from either implementation.
  const selected = [];
  let total = 0;
  for (let base = 0; base < items; base += 100)
    for (let v = minValue; v < 100 && base + v < items; v++) {
      if ((base + v) % 3 === 0) continue;
      selected.push({ label: "device-" + (base + v), value: v, active: true });
      total += v;
    }
  return {
    id,
    primary: true,
    items,
    repeats,
    input: JSON.stringify({ readings, minValue }),
    expected: { selected, total },
  };
}
const workloads = [
  workload("small", 65, 128, 25),
  workload("sparse", 1025, 8, 95),
];
const plan = {
  schema: "rustbucket/decision-v1",
  component: "readings",
  adapter: "decide.mjs",
  sources: [
    "package.json",
    "original.js",
    "original.ts",
    "contract.ts",
    "component.rs",
  ],
  fixtures: "fixtures.json",
  binding: "generated",
  widths: [1, 64],
  optimized: true,
  timeoutMs: 30000,
};
save("fixtures.json", { activation, workloads });
save("plan.json", plan);
