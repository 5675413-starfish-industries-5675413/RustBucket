// Runs only with the explicit local qualification flag, after the real renderer starts.
import { app, ipcMain } from "electron";
import { join } from "node:path";
import { blackDetect, silenceDetect } from "./ffmpeg.js";
import { disableIntervals, intervalStatus } from "./ffmpegUtil.js";
import { hasDisabledNetworking } from "./networking.js";

async function exercise() {
  const filePath = join(app.getPath("userData"), "fixture.mkv");
  if (!app.isPackaged || !hasDisabledNetworking())
    throw Error("Expected isolated packaged run");
  const initial = intervalStatus();
  async function scan() {
    const results = [];
    for (const silence of [false, true])
      for (const boundingMode of [true, false]) {
        const segments: { start: number; end: number }[] = [];
        const progress: number[] = [];
        const before = intervalStatus().calls;
        await (silence ? silenceDetect : blackDetect)({
          filePath,
          streamId: undefined,
          from: 0.25,
          to: 4.75,
          boundingMode,
          ffmpegHwaccel: "none",
          filterOptions: silence
            ? { noise: "-45dB", d: "0.15" }
            : { d: "0.15" },
          onProgress: (p) => progress.push(p),
          onSegmentDetected: (s) => segments.push(s),
        });
        results.push({
          silence,
          boundingMode,
          segments,
          progress,
          calls: intervalStatus().calls - before,
        });
      }
    return results;
  }
  const active = await scan();
  const after = intervalStatus();
  disableIntervals();
  const rollback = await scan();
  console.log(
    "RUSTBUCKET_RESULT " +
      JSON.stringify({
        packaged: app.isPackaged,
        electron: process.versions.electron,
        node: process.versions.node,
        initial,
        active,
        after,
        rollback,
        final: intervalStatus(),
      }),
  );
}
if (process.argv.includes("--rustbucket-qualify")) {
  ipcMain.once("renderer-ready", () => {
    exercise()
      .then(() => app.exit(0))
      .catch((err: unknown) => {
        console.error(err);
        app.exit(1);
      });
  });
}
