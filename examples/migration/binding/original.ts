import type { Request, Summary } from "./contract.js";
export function summarize(input: Request): Summary {
  if (input.readings.some((r) => r.label === ""))
    throw new Error("empty label");
  const selected = input.readings.filter(
    (r) => r.active && r.value >= input.minValue,
  );
  const total = selected.reduce((sum, r) => sum + r.value, 0);
  return {
    selected,
    total,
    ...(input.calibration ? { calibration: input.calibration } : {}),
  };
}
