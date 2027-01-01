import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const root = resolve(process.argv[2]);
const load = (file) => import(pathToFileURL(join(root, file)).href);
const upstream = await load("source/src/main/ffmpegUtil.ts");
const { createBinding } = await load("node/index.mjs");
function reference(x) {
  const result = x.previous === undefined ? {} : { previous: x.previous };
  if (x.finish) {
    if (!x.bounding && x.previous !== undefined)
      result.segment = { start: x.from + x.previous, end: x.to };
    return result;
  }
  const parsed = (
    x.silence ? upstream.parseSilenceDetectLine : upstream.parseBlackDetectLine
  )(x.line);
  if (!parsed) return result;
  const { start, end } = parsed;
  if (x.bounding) result.segment = { start: x.from + start, end: x.from + end };
  else {
    result.previous = start + (end - start) / 2;
    result.segment = {
      start: x.from + (x.previous ?? 0),
      end: x.from + result.previous,
    };
  }
  return result;
}
const api = createBinding(reference);
const base = {
  from: 0.25,
  to: 4.75,
  bounding: true,
  finish: false,
  silence: false,
  line: "[Parsed_blackdetect_0 @ 0x1234] black_start:1 black_end:2 black_duration:1",
};
const expected = { segment: { start: 1.25, end: 2.25 } };
assert.equal(
  api.enable([{ input: base, expected: {} }]).reason,
  "verification-failed",
);
assert.equal(api.enable([{ input: base, expected }]).owner, "rust");
let comparisons = 0,
  segments = 0;
function check(input) {
  const result = api.call(input);
  assert.deepEqual(result, reference(input), JSON.stringify(input));
  if (result.segment) segments++;
  comparisons++;
  return result;
}
for (const silence of [false, true])
  for (const bounding of [false, true]) {
    let state = {};
    for (let i = 0; i < 1024; i++) {
      const value = (i % 29) / 8;
      const label = silence ? "silencedetect" : "blackdetect";
      const address = i % 2 ? "0xFA09" : "000abEF";
      const prefix =
        "[Parsed_" + label + "_" + (i % 5) + " @ " + address + "] ";
      const gap = [" | ", "\t", "\uFEFF", "||", "\u0085"][i % 5];
      const data = silence
        ? "silence_end: " + value + gap + "silence_duration: 0.25"
        : "black_start:" +
          value +
          " black_end:" +
          (value + 1) +
          " black_duration:1";
      const line = [
        prefix + data,
        prefix + data + " trailing",
        prefix + data.replace(":", ":-"),
        prefix + data.replace("0.", "0.."),
        prefix + data.slice(0, -2),
        "unexpected",
        prefix.replace(address, "Z") + data,
        " " + prefix + data,
        prefix + data.replace(/\d/g, "."),
        prefix + data,
      ][i % 10];
      const result = check({ ...base, silence, bounding, line, ...state });
      state = Object.hasOwn(result, "previous")
        ? { previous: result.previous }
        : {};
    }
    check({ ...base, silence, bounding, ...state, finish: true });
  }
assert.equal(api.status().owner, "rust");
assert.equal(api.disable().owner, "typescript");
assert.deepEqual(api.call(base), expected);
console.log(
  JSON.stringify({
    comparisons,
    segments,
    rejectedMismatch: true,
    rollback: true,
  }),
);
