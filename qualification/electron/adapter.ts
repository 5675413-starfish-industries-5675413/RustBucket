// Qualification overlay. Upstream retains decoding, cancellation, progress and callbacks.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseBlackDetectLine as black,
  parseSilenceDetectLine as silence,
} from "./rbOriginal.js";
import type { Detection, Transition, Binding } from "./rbBinding.mjs";
export { getFfmpegJpegQuality } from "./rbOriginal.js";

function original(x: Detection): Transition {
  const state: Transition =
    x.previous === undefined ? {} : { previous: x.previous };
  if (x.finish) {
    if (!x.bounding && x.previous !== undefined)
      state.segment = { start: x.from + x.previous, end: x.to };
    return state;
  }
  const match = (x.silence ? silence : black)(x.line);
  if (!match) return state;
  const { start, end } = match;
  if (x.bounding) state.segment = { start: x.from + start, end: x.from + end };
  else {
    state.previous = start + (end - start) / 2;
    state.segment = {
      start: x.from + (x.previous ?? 0),
      end: x.from + state.previous,
    };
  }
  return state;
}

let binding: Binding | undefined;
let reason = "default";
let calls = 0;
let skipped = 0;
export function intervalStatus() {
  return {
    ...(binding?.status() ?? { owner: "typescript", reason, checked: 0 }),
    calls,
    skipped,
  };
}
export function disableIntervals() {
  reason = "disabled";
  binding?.disable();
}
export function enableIntervals() {
  binding = undefined;
  reason = "artifact-unavailable";
  try {
    const desktop = !!process.versions.electron;
    if (desktop && process.versions.electron !== "45.0.0") return;
    const root = desktop
      ? join(process.resourcesPath, "rustbucket")
      : join(process.cwd(), "..", "node");
    const pin = desktop ? "__DESKTOP_PIN__" : "__NODE_PIN__";
    const hash = createHash("sha256");
    for (const file of [
      "manifest.json",
      "build.json",
      "index.mjs",
      "integrity.mjs",
      "platform.mjs",
      "schema.json",
      "native.node",
    ])
      hash.update(readFileSync(join(root, file)));
    if (hash.digest("hex") !== pin) return;
    const addon = createRequire(import.meta.url)(
      join(root, "index.mjs"),
    ) as typeof import("./rbBinding.mjs");
    const candidate = addon.createBinding(original);
    const base = {
      silence: false,
      from: 2,
      to: 12,
      bounding: true,
      finish: false,
      line: "[Parsed_blackdetect_0 @ 0xab] black_start:1 black_end:3 black_duration:2",
    };
    candidate.enable([
      { input: base, expected: { segment: { start: 3, end: 5 } } },
      {
        input: { ...base, bounding: false },
        expected: { previous: 2, segment: { start: 2, end: 4 } },
      },
      {
        input: { ...base, bounding: false, previous: 2, finish: true },
        expected: { previous: 2, segment: { start: 4, end: 12 } },
      },
      {
        input: {
          ...base,
          silence: true,
          line: "[Parsed_silencedetect_1 @ 01FF] silence_end: 4 | silence_duration: 2",
        },
        expected: { segment: { start: 4, end: 6 } },
      },
      { input: { ...base, line: "unrelated" }, expected: {} },
    ]);
    binding = candidate;
  } catch (error) {
    console.warn("Interval binding unavailable", error);
  }
}
if (process.env["RUSTBUCKET_INTERVALS"] === "rust") enableIntervals();

export function detectStep(input: Detection): Transition {
  if (binding?.status().owner !== "rust") return original(input);
  // Keep inputs outside the finite, bounded native contract on the original path.
  if (
    input.line.length > 16384 ||
    !input.line.isWellFormed() ||
    /\d{200}/.test(input.line) ||
    [input.from, input.to, input.previous ?? 0].some(
      (n) => !(Math.abs(n) < 1e250),
    )
  ) {
    skipped++;
    return original(input);
  }
  const result = binding.call(input);
  calls++;
  if (calls === 1 && process.env["VITEST"])
    process.stdout.write("RUSTBUCKET_NATIVE_INTERVAL\n");
  return result;
}
const parse = (line: string, isSilence: boolean) =>
  detectStep({
    line,
    silence: isSilence,
    from: 0,
    to: 0,
    bounding: true,
    finish: false,
  }).segment;
export const parseBlackDetectLine = (line: string) => parse(line, false);
export const parseSilenceDetectLine = (line: string) => parse(line, true);
