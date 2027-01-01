import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
const root = resolve(process.argv[2]);
const original = (name) =>
  readFileSync(join(root, "source/src/main", name), "utf8");
const here = (name) => readFileSync(join(import.meta.dirname, name), "utf8");
function pin(kind) {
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
    hash.update(readFileSync(join(root, kind, file)));
  return hash.digest("hex");
}
function once(source, find, replacement) {
  assert.equal(source.split(find).length, 2, find);
  return source.replace(find, replacement);
}
const before = original("ffmpeg.ts");
const start = before.indexOf("  function customMatcher(line: string) {");
const end = before.indexOf("  return { ffmpegArgs: args };", start);
assert.ok(start > 0 && end > start);
const overlay = `  if(intervalStatus().owner !== "rust") {
${before.slice(start, end)}
    return { ffmpegArgs: args };
  }
  const silence = matchLineTokens === parseSilenceDetectLine;
  function advance(line: string, finish: boolean) {
    const next = detectStep({ line, silence, from, to, bounding: boundingMode, finish,
      ...(lastMidpoint == null ? {} : {previous:lastMidpoint}) });
    if (next.segment) onSegmentDetected(next.segment);
    lastMidpoint = next.previous;
  }
  handleProgress(process, to - from, onProgress, line => advance(line, false));
  await process;
  advance('', true);

`;
const files = {
  "rbOriginal.ts": original("ffmpegUtil.ts"),
  "rbBinding.d.mts": readFileSync(join(root, "node/index.d.mts"), "utf8"),
  "rbProbe.ts": here("probe.ts"),
  "ffmpegUtil.ts": here("adapter.ts")
    .replace("__NODE_PIN__", pin("node"))
    .replace("__DESKTOP_PIN__", pin("app/ffmpeg/darwin-arm64/rustbucket")),
  "ffmpeg.ts": once(
    before.slice(0, start) + overlay + before.slice(end),
    "import { getFfmpegJpegQuality,",
    "import { detectStep, intervalStatus, getFfmpegJpegQuality,",
  ),
  "index.ts": once(
    original("index.ts"),
    "import * as ffmpeg from './ffmpeg.js';",
    "import * as ffmpeg from './ffmpeg.js';\nimport './rbProbe.js';",
  ),
};
for (const [name, body] of Object.entries(files))
  writeFileSync(join(root, "app/src/main", name), body);
