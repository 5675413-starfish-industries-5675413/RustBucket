import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
const root = resolve(process.argv[2]);
const output = join(root, "desktop-checks");
mkdirSync(output);
const digest = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const source = join(root, "package/mac-arm64/LosslessCut.app");
const missing = join(root, "absent/mac-arm64/LosslessCut.app");
const zip = join(output, "LosslessCut-local.zip");
const restored = join(output, "Clean install");
const app = join(restored, "LosslessCut.app");
function run(cmd, args) {
  execFileSync(cmd, args, { timeout: 180000, stdio: "inherit" });
}
run("/usr/bin/ditto", ["-c", "-k", "--keepParent", source, zip]);
run("/usr/bin/ditto", ["-x", "-k", zip, restored]);
const resources = (dir) => join(dir, "Contents/Resources");
const native = (dir) => join(resources(dir), "rustbucket/native.node");
for (const dir of [app, missing]) {
  run("/usr/bin/codesign", ["--verify", "--strict", "--deep", dir]);
  assert.equal(
    digest(join(resources(dir), "app.asar")),
    digest(join(resources(source), "app.asar")),
  );
  for (const tool of ["ffmpeg", "ffprobe"])
    run(join(resources(dir), tool), ["-version", "-hide_banner"]);
}
assert.ok(!existsSync(native(missing)));
assert.equal(
  digest(native(app)),
  digest(join(root, "app/ffmpeg/darwin-arm64/rustbucket/native.node")),
);
run("/usr/bin/codesign", ["--verify", "--strict", native(app)]);
const fixture = join(output, "fixture.mkv");
// Deterministic test signal only. White frames with two black spans and gated seeded noise.
run(join(resources(app), "ffmpeg"), [
  "-v",
  "error",
  "-nostdin",
  "-f",
  "lavfi",
  "-i",
  "color=c=white:s=96x64:r=20:d=5,drawbox=color=black:t=fill:enable='gte(t,1)*lt(t,2)+gte(t,3)*lt(t,4)'",
  "-f",
  "lavfi",
  "-i",
  "anoisesrc=color=white:r=48000:d=5:seed=19,volume=0:enable='gte(t,0.75)*lt(t,1.25)+gte(t,2.5)*lt(t,3.5)'",
  "-c:v",
  "ffv1",
  "-c:a",
  "pcm_s16le",
  "-fflags",
  "+bitexact",
  "-flags:v",
  "+bitexact",
  "-flags:a",
  "+bitexact",
  fixture,
]);
const profile = join(output, "Local profile");
mkdirSync(profile);
copyFileSync(fixture, join(profile, "fixture.mkv"));
const expected = [
  [
    [1, 2],
    [3, 4],
  ],
  [
    [0.25, 1.5],
    [1.5, 3.5],
    [3.5, 4.75],
  ],
  [
    [0.768, 1.258667],
    [2.517333, 3.52],
  ],
  [
    [0.25, 1.0133335],
    [1.0133335, 3.0186665],
    [3.0186665, 4.75],
  ],
];
const stages = [];
let baseline;
for (const stage of ["default", "native", "restart", "missing"]) {
  const dir = stage === "missing" ? missing : app;
  const selected = stage === "native" || stage === "missing";
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.RUSTBUCKET_INTERVALS;
  if (selected) env.RUSTBUCKET_INTERVALS = "rust";
  const result = spawnSync(
    join(dir, "Contents/MacOS/LosslessCut"),
    [
      "--user-data-dir=" + profile,
      "--config-dir=" + profile,
      "--disable-networking",
      "--rustbucket-qualify",
    ],
    {
      cwd: output,
      env,
      encoding: "utf8",
      timeout: 60000,
      killSignal: "SIGKILL",
    },
  );
  writeFileSync(
    join(output, stage + ".log"),
    result.stdout + "\n" + result.stderr,
  );
  assert.equal(result.status, 0, stage + " exited unsuccessfully");
  const lines = result.stdout
    .split("\n")
    .filter((l) => l.startsWith("RUSTBUCKET_RESULT "));
  assert.equal(lines.length, 1);
  const data = JSON.parse(lines[0].slice("RUSTBUCKET_RESULT ".length));
  assert.equal(data.packaged, true);
  assert.equal(data.electron, "45.0.0");
  assert.equal(data.node, "24.22.0");
  const rust = stage === "native";
  assert.equal(data.initial.owner, rust ? "rust" : "typescript");
  assert.equal(
    data.initial.reason,
    rust ? "verified" : selected ? "artifact-unavailable" : "default",
  );
  assert.equal(data.after.owner, data.initial.owner);
  assert.equal(data.initial.checked, rust ? 5 : 0);
  assert.equal(data.after.skipped, 0);
  assert.equal(data.final.owner, "typescript");
  assert.equal(data.final.calls, data.after.calls);
  assert.equal(
    data.after.calls,
    data.active.reduce((n, row) => n + row.calls, 0),
  );
  for (const group of [data.active, data.rollback]) {
    assert.equal(group.length, 4);
    for (const [i, r] of group.entries()) {
      assert.equal(r.silence, i >= 2);
      assert.equal(r.boundingMode, i % 2 === 0);
      assert.ok(rust && group === data.active ? r.calls > 0 : r.calls === 0);
      assert.equal(r.progress[0], 0);
      assert.equal(r.progress.at(-1), 1);
      assert.equal(r.segments.length, expected[i].length);
      r.segments.forEach(({ start, end }, j) => {
        assert.ok(
          Math.abs(start - expected[i][j][0]) < 1e-9 &&
            Math.abs(end - expected[i][j][1]) < 1e-9,
        );
      });
    }
    const observations = group.map(({ segments, progress }) => ({
      segments,
      progress,
    }));
    baseline ??= observations;
    assert.deepEqual(observations, baseline);
  }
  assert.equal(digest(fixture), digest(join(profile, "fixture.mkv")));
  stages.push({
    stage,
    initial: data.initial,
    after: data.after,
    final: data.final,
  });
}
const summary = {
  schema: "rustbucket/electron-package-v1",
  electron: "45.0.0",
  node: "24.22.0",
  zip: digest(zip),
  asar: digest(join(resources(app), "app.asar")),
  native: digest(native(app)),
  media: digest(fixture),
  stages,
  observations: baseline,
  scans: stages.length * 8,
};
writeFileSync(
  join(root, "desktop.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
console.log(JSON.stringify(summary));
