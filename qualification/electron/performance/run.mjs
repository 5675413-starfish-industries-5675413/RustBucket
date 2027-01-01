import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  renameSync,
  symlinkSync,
  copyFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import {
  plan,
  hash,
  sha,
  jobs,
  order,
  checkTrial,
  report,
  replay,
} from "./protocol.mjs";
const [mode, folder, dest] = process.argv.slice(2);
assert.ok(["pilot", "collect", "audit"].includes(mode));
const root = resolve(folder);
const entry = (f) => join(root, f);
const read = (f) => readFileSync(f, "utf8");
const json = (f) => JSON.parse(read(f));
const digest = (f) => sha(readFileSync(f));
function write(file, data) {
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(data) + "\n", { flag: "wx" });
  assert.ok(!existsSync(file));
  renameSync(tmp, file);
}
const code = () =>
  Object.fromEntries(
    [
      "plan.json",
      "probe.ts",
      "protocol.mjs",
      "run.mjs",
      "build.mjs",
      "media.mjs",
      "../package.mjs",
    ].map((name) => [name, digest(join(import.meta.dirname, name))]),
  );
const now = () => new Date().toISOString();
function command(bin, ...args) {
  return execFileSync(bin, args, { timeout: 20000, encoding: "utf8" }).trim();
}
function power() {
  const raw = command("pmset", "-g", "batt");
  const source = raw.match(/'(AC|Battery) Power'/)?.[1];
  const percent = Number(raw.match(/(\d+)%/)?.[1]);
  const external = command(
    "ioreg",
    "-r",
    "-c",
    "AppleSmartBattery",
    "-w0",
  ).match(/"ExternalConnected" = (Yes|No)/)?.[1];
  assert.ok(source && Number.isFinite(percent) && external);
  assert.equal(
    external === "Yes",
    source === "AC",
    "power source disagreement",
  );
  assert.ok(source === "AC" || percent >= 40, "battery too low");
  const modes = command("pmset", "-g", "custom")
    .split("\n")
    .filter((l) => /powermode|Power:/.test(l))
    .map((l) => l.trim());
  const therm = command("pmset", "-g", "therm");
  assert.doesNotMatch(therm, /CPU_Speed_Limit\s*=\s*([0-9]{1,2})\b/);
  return { time: now(), source, percent, external, modes, therm };
}
const inputs = (dir) => {
  const media = json(join(dir, "media.json"));
  assert.deepEqual(
    media.profiles.map((p) => [p.id, p.duration, p.intervals.length]),
    [
      ["meeting", 30, 3],
      ["speech", 165, 15],
      ["dense", 300, 600],
    ],
  );
  const metadata = {};
  for (const p of media.profiles) {
    const f = join(dir, p.id + ".metadata");
    metadata[p.id] = digest(f);
    const fields = Array.from(
      read(f).matchAll(/^lavfi\.(?:black|silence)_(start|end)=([\d.]+)$/gm),
      (m) => [m[1], Number(m[2])],
    );
    assert.deepEqual(
      fields,
      p.intervals.flatMap(([a, b]) => [
        ["start", a],
        ["end", b],
      ]),
    );
  }
  return { media, metadata };
};
function audit() {
  const freeze = json(entry("manifest.json"));
  assert.deepEqual(freeze.plan, plan);
  assert.deepEqual(freeze.code, code());
  const { media, metadata } = inputs(root);
  assert.equal(freeze.media, hash(media));
  assert.deepEqual(freeze.metadata, metadata);
  const final = json(entry("index.json"));
  assert.equal(final.manifest, digest(entry("manifest.json")));
  assert.equal(final.rows.length, (freeze.pilot ? 1 : plan.pairs) * 2);
  assert.ok(final.interruptions.length <= plan.maxInterruptedPairs);
  function checkPower(state) {
    assert.ok(["AC", "Battery"].includes(state.source));
    assert.equal(state.source, freeze.power.source);
    assert.equal(state.external, state.source === "AC" ? "Yes" : "No");
    assert.ok(state.source === "AC" || state.percent >= 40);
    assert.deepEqual(state.modes, freeze.power.modes);
    assert.doesNotMatch(state.therm, /CPU_Speed_Limit\s*=\s*([0-9]{1,2})\b/);
  }
  checkPower(freeze.power);
  const attempts = new Map();
  let last = 0;
  for (const [file, d] of final.interruptions) {
    assert.match(file, /^\d+-\d+-interrupted\.json$/);
    const record = json(entry(file));
    assert.equal(digest(entry(file)), d);
    const i = record.index,
      j = attempts.get(i) ?? 0;
    assert.ok(
      Number.isInteger(i) && i >= 0 && i < final.rows.length / 2 && last <= i,
    );
    assert.ok(order(i).includes(record.owner));
    assert.equal(file, i + "-" + j + "-interrupted.json");
    if (record.signal === "SIGTERM") assert.equal(record.exitCode, null);
    else {
      assert.match(
        record.signal,
        /^Exiting normally, received signal (2|15)\.$/,
      );
      assert.equal(record.exitCode, 255);
    }
    assert.equal(record.freeze, final.manifest);

    last = i;
    checkPower(record.start);
    checkPower(record.end);
    assert.equal(record.discarded.length, order(i).indexOf(record.owner));
    for (const [name, h] of record.discarded) {
      assert.equal(name, i + "-" + j + "-" + order(i)[0] + ".json");
      assert.equal(digest(entry(name)), h);
    }
    attempts.set(i, j + 1);
  }
  const trials = final.rows.map(([name, d], k) => {
    const i = Math.floor(k / 2),
      owner = order(i)[k % 2];
    assert.equal(
      name,
      i + "-" + (attempts.get(i) ?? 0) + "-" + owner + ".json",
    );
    assert.equal(digest(entry(name)), d);
    const t = json(entry(name));
    assert.equal(t.freeze, final.manifest);
    assert.equal(t.schedule, hash(schedule(i, media.profiles)));
    for (const state of [t.start, t.end]) {
      checkPower(state);
    }
    return t;
  });
  const result = report(trials, media.profiles, freeze.pilot);
  assert.deepEqual(result, json(entry("report.json")));
  assert.ok(!existsSync(entry("invalid.json")));
  console.log(
    JSON.stringify({
      status: "audited",
      pairs: result.pairs,
      decision: result.decision,
      interruptions: final.interruptions.length,
      index: digest(entry("index.json")),
      report: digest(entry("report.json")),
    }),
  );
}
function schedule(i, profiles) {
  const ordered = jobs(i)
    .map((id) => profiles.find((p) => p.id === id))
    .map(({ id, file, duration, silence, bounding, filterOptions }) => ({
      id,
      file,
      duration,
      silence,
      bounding,
      filterOptions,
    }));
  return {
    jobs: ordered,
    lines: replay().lines,
    timerMs: plan.timerMs,
    settleMs: plan.settleMs,
    warmups: plan.warmups,
    trials: plan.trials,
  };
}
function collect() {
  const build = resolve(dest),
    mediaDir = resolve(process.argv[5]);
  const app = join(build, "package/mac-arm64/LosslessCut.app");
  const exe = join(app, "Contents/MacOS/LosslessCut");
  const resources = join(app, "Contents/Resources");
  const files = () =>
    Object.fromEntries(
      ["app.asar", "rustbucket/native.node", "ffmpeg", "ffprobe"].map((p) => [
        p,
        digest(join(resources, p)),
      ]),
    );
  const pilot = mode === "pilot";
  command("/usr/bin/codesign", "--verify", "--deep", "--strict", app);
  const { media, metadata } = inputs(mediaDir);
  for (const f of [
    "media.json",
    ...media.profiles.map((p) => p.id + ".metadata"),
  ])
    copyFileSync(join(mediaDir, f), entry(f));
  function validateMedia() {
    for (const p of media.profiles)
      assert.equal(digest(join(mediaDir, p.file)), p.sha256);
    for (const [f, [, d]] of Object.entries(media.inputs))
      assert.equal(digest(join(mediaDir, f)), d);
  }
  validateMedia();
  const freeze = {
    pilot,
    plan,
    code: code(),
    media: hash(media),
    metadata,
    artifacts: files(),
    power: power(),
    arch: process.arch,
    hardware: command(
      "sysctl",
      "machdep.cpu.brand_string",
      "hw.ncpu",
      "hw.memsize",
    ),
    os: command("sw_vers"),
    base: command("git", "rev-parse", "HEAD"),
    node: process.version,
    tests: {},
  };
  for (const side of order(0)) {
    const r = json(join(build, side + ".json"));
    assert.equal(r.numPassedTests, 167);
    assert.equal(r.numTotalTests, 167);
    freeze.tests[side] = {
      passed: r.numPassedTests,
      sha256: digest(join(build, side + ".json")),
    };
  }
  write(entry("manifest.json"), freeze);
  const manifest = digest(entry("manifest.json"));
  const index = { manifest, rows: [], interruptions: [] };
  const trials = [];
  function guard() {
    const p = power();
    assert.equal(p.source, freeze.power.source, "power changed");
    assert.deepEqual(p.modes, freeze.power.modes);
    return p;
  }
  for (let i = 0; i < (pilot ? 1 : plan.pairs); i++) {
    attempts: for (let attempt = 0; ; attempt++) {
      const pair = [];
      for (const owner of order(i)) {
        const id = i + "-" + attempt + "-" + owner;
        const profile = entry("profile-" + id);
        mkdirSync(profile);
        symlinkSync(mediaDir, join(profile, "media"), "dir");
        const spec = schedule(i, media.profiles);
        write(join(profile, "schedule.json"), spec);
        const env = { ...process.env, RUSTBUCKET_INTERVALS: owner };
        delete env.ELECTRON_RUN_AS_NODE;
        const start = guard();
        const proc = spawnSync(
          exe,
          [
            "--user-data-dir=" + profile,
            "--config-dir=" + profile,
            "--disable-networking",
            "--rustbucket-profile",
            "-ApplePersistenceIgnoreState",
            "YES",
          ],
          {
            env,
            cwd: root,
            detached: true,
            encoding: "utf8",
            timeout: 90000,
            killSignal: "SIGKILL",
            maxBuffer: 8 * 1024 * 1024,
          },
        );
        writeFileSync(entry(id + ".log"), proc.stdout + "\n" + proc.stderr);
        const end = guard();
        const signal = proc.stderr.match(
          /^RB_SIGNAL (Exiting normally, received signal (2|15)\.)$/m,
        )?.[1];
        const interruptedApp =
          proc.signal === "SIGTERM" && !proc.error && proc.status === null;
        if (
          interruptedApp ||
          (signal &&
            proc.status === 1 &&
            /^  exitCode: 255,$/m.test(proc.stderr))
        ) {
          const f = i + "-" + attempt + "-interrupted.json";
          write(entry(f), {
            index: i,
            owner,
            signal: interruptedApp ? proc.signal : signal,
            exitCode: interruptedApp ? null : 255,
            start,
            end,
            freeze: manifest,
            discarded: pair.map(({ name, digest }) => [name, digest]),
          });
          index.interruptions.push([f, digest(entry(f))]);
          console.warn(
            now(),
            id,
            proc.signal ?? signal,
            "discarding entire pair",
          );
          assert.ok(index.interruptions.length <= plan.maxInterruptedPairs);
          continue attempts;
        }
        assert.equal(
          proc.status,
          0,
          id + " failed " + (proc.signal ?? proc.error?.message ?? proc.status),
        );
        assert.doesNotMatch(
          proc.stdout + proc.stderr,
          /Failed to parse ffmpeg progress line/,
        );
        const result = proc.stdout
          .split("\n")
          .filter((line) => line.startsWith("RB_PROFILE "));
        assert.equal(result.length, 1);
        const t = {
          ...JSON.parse(result[0].slice("RB_PROFILE ".length)),
          owner,
          index: i,
          freeze: manifest,
          schedule: hash(spec),
          start,
          end,
        };
        const name = id + ".json";
        write(entry(name), t);
        checkTrial(t, i, owner, media.profiles);
        pair.push({ name, t, digest: digest(entry(name)) });
        console.log(now(), id, start.source, "validated");
      }
      for (const row of pair) {
        trials.push(row.t);
        index.rows.push([row.name, row.digest]);
      }
      break;
    }
  }
  validateMedia();
  assert.deepEqual(freeze.artifacts, files());
  assert.deepEqual(freeze.code, code());
  assert.equal(digest(entry("manifest.json")), manifest);
  write(entry("report.json"), report(trials, media.profiles, pilot));
  write(entry("index.json"), index);
  audit();
}
if (mode === "audit") audit();
else {
  mkdirSync(root, { mode: 0o700 });
  try {
    collect();
  } catch (e) {
    write(entry("invalid.json"), { time: now(), error: e.message });
    throw e;
  }
}
