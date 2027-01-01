// Only compiled into the benchmark app. Both arms share this main entry and the same ASAR.
import { app, ipcMain } from "electron";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { blackDetect, silenceDetect, benchTimes } from "./ffmpeg.js";
import { detectStep, disableIntervals, intervalStatus } from "./ffmpegUtil.js";
import { parseBlackDetectLine, parseSilenceDetectLine } from "./rbOriginal.js";
import { hasDisabledNetworking } from "./networking.js";
import assert from "node:assert/strict";

type Span = { start: number; end: number };
type Job = {
  id: string;
  file: string;
  duration: number;
  bounding: boolean;
  silence: boolean;
  filterOptions: Record<string, string>;
};
const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
const usage = (start: NodeJS.CpuUsage) => {
  const d = process.cpuUsage(start);
  return (d.user + d.system) / 1000;
};

async function job(profile: Job, media: string, tick: number) {
  const segments: Span[] = [];
  const progress: number[] = [];
  const before = intervalStatus();
  const cpuLines = benchTimes.length;
  let rss = process.memoryUsage.rss(),
    mark = performance.now(),
    lag = 0,
    samples = 0;
  function sample() {
    const now = performance.now();
    lag = Math.max(lag, now - mark - tick);
    mark = now;
    rss = Math.max(rss, process.memoryUsage.rss());
    samples++;
  }
  const timer = setInterval(sample, tick);
  const cpu = process.cpuUsage();
  const start = performance.now();
  try {
    await (profile.silence ? silenceDetect : blackDetect)({
      filePath: join(media, profile.file),
      streamId: undefined,
      from: 0,
      to: profile.duration,
      boundingMode: profile.bounding,
      ffmpegHwaccel: "none",
      filterOptions: profile.filterOptions,
      onProgress: (p) => progress.push(p),
      onSegmentDetected: (s) => segments.push(s),
    });
  } finally {
    clearInterval(timer);
  }
  const ms = performance.now() - start;
  const mainCpu = usage(cpu);
  sample();
  const after = intervalStatus();
  assert.equal(after.owner, before.owner);
  assert.equal(benchTimes.length, cpuLines + 1);
  return {
    id: profile.id,
    ms,
    mainCpu,
    ffCpu: benchTimes[cpuLines],
    rss,
    lag,
    samples,
    progress,
    segments,
    calls: after.calls - before.calls,
    skips: after.skipped - before.skipped,
  };
}

function replay(lines: string[], rust: boolean) {
  const before = intervalStatus();
  const outputs: (Span | undefined)[] = [];
  const cpu = process.cpuUsage();
  const start = performance.now();
  for (const [i, line] of lines.entries()) {
    const silence = i % 2 === 1;
    outputs.push(
      rust
        ? detectStep({
            line,
            silence,
            from: 0,
            to: 300,
            bounding: true,
            finish: false,
          }).segment
        : (silence ? parseSilenceDetectLine : parseBlackDetectLine)(line),
    );
  }
  const ms = performance.now() - start;
  const mainCpu = usage(cpu);
  const after = intervalStatus();
  return {
    id: "replay",
    ms,
    mainCpu,
    calls: after.calls - before.calls,
    skips: after.skipped - before.skipped,
    digest: digest(outputs),
  };
}

async function run() {
  assert.ok(app.isPackaged && hasDisabledNetworking());
  const profile = app.getPath("userData");
  const media = join(profile, "media");
  const { jobs, lines, timerMs, settleMs, warmups, trials } = JSON.parse(
    readFileSync(join(profile, "schedule.json"), "utf8"),
  ) as {
    jobs: Job[];
    lines: string[];
    timerMs: number;
    settleMs: number;
    warmups: number;
    trials: number;
  };
  const initial = intervalStatus();
  await delay(settleMs);
  type Observation =
    Awaited<ReturnType<typeof job>> | ReturnType<typeof replay>;
  const rows: Observation[] = [];
  const warm: Observation[] = [];
  for (let i = 0; i < warmups + trials; i++) {
    for (const j of jobs) {
      await delay(25);
      (i < warmups ? warm : rows).push(await job(j, media, timerMs));
    }
  }
  for (let i = 0; i < warmups + trials; i++) {
    await delay(25);
    (i < warmups ? warm : rows).push(replay(lines, initial.owner === "rust"));
  }
  const after = intervalStatus();
  disableIntervals();
  const rollback = await job(jobs[0]!, media, timerMs);
  console.log(
    "RB_PROFILE " +
      JSON.stringify({
        electron: process.versions.electron,
        node: process.versions.node,
        initial,
        warm,
        rows,
        after,
        rollback,
        final: intervalStatus(),
      }),
  );
}
if (process.argv.includes("--rustbucket-profile"))
  ipcMain.once("renderer-ready", () => {
    run()
      .then(() => app.exit(0))
      .catch((err: unknown) => {
        console.error(err);
        app.exit(1);
      });
  });
