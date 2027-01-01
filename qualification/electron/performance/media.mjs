import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const base = resolve(process.argv[2]),
  cwd = resolve(process.argv[3]);
mkdirSync(cwd, { recursive: true });
const exe = join(base, "app/ffmpeg/darwin-arm64/ffmpeg");
const digest = (f) =>
  createHash("sha256").update(readFileSync(f)).digest("hex");
assert.equal(
  digest(exe),
  "09fff5ab06c3530e3c6e0b205b4c07cf8c84d4f1b05b29889f7143e7c76f8bdc",
);
const inputs = {
  "meeting.webm": [
    "https://media.xiph.org/video/derf/webm/FourPeople_1280x720_60.webm",
    "1e4a5df7e67ae985370321cc2c91b8595f7e3433ad8ee1e84da7a26ff5254deb",
  ],
  "speech.flac": [
    "https://raw.githubusercontent.com/openai/whisper/main/tests/jfk.flac",
    "63a4b1e4c1dc655ac70961ffbf518acd249df237e5a0152faae9a4a836949715",
  ],
};
for (const [f, [url, sha]] of Object.entries(inputs)) {
  if (!existsSync(join(cwd, f)))
    execFileSync(
      "curl",
      ["-fsSL", "--max-time", "120", "--retry", "2", url, "-o", f],
      { cwd },
    );
  assert.equal(digest(join(cwd, f)), sha);
}
function ff(...args) {
  const res = execFileSync(exe, ["-nostdin", "-hide_banner", ...args], {
    cwd,
    timeout: 120000,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    stdio: "pipe",
  });
  return res;
}
const profiles = [
  {
    id: "meeting",
    file: "meeting.mp4",
    duration: 30,
    silence: false,
    bounding: true,
    args: [
      "-stream_loop",
      "-1",
      "-i",
      "meeting.webm",
      "-t",
      "30",
      "-an",
      "-vf",
      "fps=30,drawbox=color=black:t=fill:enable='gte(mod(t,10),4)*lt(mod(t,10),4.5)'",
      "-c:v",
      "libx264",
      "-threads",
      "2",
      "-preset",
      "veryfast",
      "-crf",
      "20",
    ],
  },
  {
    id: "speech",
    file: "talk.flac",
    duration: 165,
    silence: true,
    bounding: false,
    args: [
      "-stream_loop",
      "14",
      "-i",
      "speech.flac",
      "-t",
      "165",
      "-af",
      "asetnsamples=n=441,volume=0:enable='gte(mod(t,11),5)*lt(mod(t,11),5.5)'",
      "-c:a",
      "flac",
      "-sample_fmt",
      "s16",
    ],
  },
  {
    id: "dense",
    file: "dense.flac",
    duration: 300,
    silence: true,
    bounding: true,
    args: [
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=white:r=48000:d=300:seed=678,asetnsamples=n=480,volume=0:enable='gte(mod(t,0.5),0.1)*lt(mod(t,0.5),0.3)'",
      "-c:a",
      "flac",
      "-sample_fmt",
      "s16",
    ],
  },
];
for (const p of profiles) {
  ff(...p.args, "-fflags", "+bitexact", p.file);
  p.sha256 = digest(join(cwd, p.file));
  p.filterOptions = p.silence ? { noise: "-45dB", d: "0.15" } : { d: "0.15" };
  const filter = p.silence
    ? "silencedetect=noise=-45dB:d=0.15,ametadata"
    : "blackdetect=d=0.15,metadata";
  // Independently read per-frame FFmpeg metadata. Never use either application's stderr parser.
  const output = ff(
    "-ss",
    "0",
    "-i",
    p.file,
    "-t",
    String(p.duration),
    "-map",
    p.silence ? "a:0" : "v:0",
    p.silence ? "-filter:a" : "-filter:v",
    filter + "=print:file=-",
    "-f",
    "null",
    "-",
  );
  writeFileSync(join(cwd, p.id + ".metadata"), output);
  const intervals = [];
  let start;
  for (const [, key, value] of output.matchAll(
    /^lavfi\.(?:black|silence)_(start|end)=([\d.]+)$/gm,
  )) {
    if (key === "start") {
      assert.equal(start, undefined);
      start = Number(value);
    } else {
      assert.ok(start !== undefined && Number(value) > start);
      intervals.push([start, Number(value)]);
      start = undefined;
    }
  }
  assert.equal(start, undefined);
  console.log(p.id, intervals.length, intervals.slice(0, 4), p.sha256);
  assert.equal(intervals.length, { meeting: 3, speech: 15, dense: 600 }[p.id]);
  p.intervals = intervals;
}
writeFileSync(
  join(cwd, "media.json"),
  JSON.stringify({ inputs, profiles }, null, 2) + "\n",
);
