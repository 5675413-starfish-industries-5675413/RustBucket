import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { createHash } from "node:crypto";
const here = import.meta.dirname;
const base = resolve(process.argv[2]),
  root = resolve(process.argv[3]),
  cwd = join(root, "app");
const read = (f) => readFileSync(f, "utf8");
const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const summary = JSON.parse(read(join(base, "summary.json")));
assert.equal(summary.revision, "89a3d70d40ef6deaae8b7e72c283917b2289374e");
execFileSync(process.execPath, [join(here, "../audit.mjs"), base], {
  stdio: "inherit",
});
mkdirSync(root, { recursive: true });
mkdirSync(cwd);
execFileSync("/bin/cp", ["-cR", join(base, "app") + "/.", cwd]);
const main = join(cwd, "src/main");
renameSync(main, join(root, "original-main"));
cpSync(join(base, "migrated-main"), main, { recursive: true });
cpSync(join(here, "probe.ts"), join(main, "rbProbe.ts"));
const file = join(main, "ffmpeg.ts");
function change(s, anchor, replace) {
  assert.equal(s.split(anchor).length, 2, anchor);
  return s.replace(anchor, replace);
}
// Run scans with a real renderer but do not take focus from the desktop.
const index = join(main, "index.ts");
const windowAnchor = "    ...savedBounds.options,";
writeFileSync(
  index,
  change(
    read(index),
    windowAnchor,
    windowAnchor +
      "\n    show: !process.argv.includes('--rustbucket-profile'),",
  ),
);
let code = read(file);
code = change(
  code,
  "function handleProgress(",
  `import * as upstream from './rbOriginal.js';
export const benchTimes:number[]=[];
function handleProgress(`,
);
code = change(
  code,
  "    // console.log('progress', line);",
  String.raw`    if (/^Exiting normally, received signal (2|15)\.$/.test(line)) console.error('RB_SIGNAL', line);
    if (line.startsWith('bench:')) {
      const m = /^bench: utime=([0-9.]+)s stime=([0-9.]+)s/.exec(line);
      if(m) benchTimes.push(1000*(Number(m[1])+Number(m[2])));
      return;
    }`,
);
code = change(
  code,
  "    ...customArgs,\n    '-f', 'null', '-',",
  "    ...customArgs,\n    '-benchmark', '-f', 'null', '-',",
);
// Bypass even the disabled migration wrapper on the original arm.
for (const f of ["parseBlackDetectLine", "parseSilenceDetectLine"])
  code = change(
    code,
    "matchLineTokens: " + f + ",",
    "matchLineTokens: intervalStatus().owner === 'rust' ? " +
      f +
      " : upstream." +
      f +
      ",",
  );
writeFileSync(file, code);
const env = {
  ...process.env,
  YARN_ENABLE_TELEMETRY: "0",
  YARN_ENABLE_NETWORK: "0",
};
delete env.RUSTBUCKET_INTERVALS;
function yarn(args, extra = {}) {
  execFileSync(process.execPath, [".yarn/releases/yarn-4.18.0.cjs", ...args], {
    cwd,
    env: { ...env, ...extra },
    stdio: "inherit",
    timeout: 240000,
  });
}
yarn(["tsc"]);
for (const owner of ["typescript", "rust"]) {
  yarn(
    ["test", "run", "--reporter=json", "--outputFile=../" + owner + ".json"],
    { RUSTBUCKET_INTERVALS: owner },
  );
  const result = JSON.parse(read(join(root, owner + ".json")));
  const names = result.testResults
    .flatMap((t) =>
      t.assertionResults.map(
        (a) => t.name.slice(cwd.length + 1) + "#" + a.fullName,
      ),
    )
    .sort();
  assert.equal(result.numPassedTests, 167);
  assert.equal(
    createHash("sha256").update(JSON.stringify(names)).digest("hex"),
    summary.counts.original.namesSha256,
  );
}
yarn(["build"]);
execFileSync(process.execPath, [join(here, "../package.mjs"), root], {
  env,
  stdio: "inherit",
  timeout: 300000,
});
const app = join(root, "package/mac-arm64/LosslessCut.app");
execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
assert.equal(
  hash(join(app, "Contents/Resources/rustbucket/native.node")),
  summary.desktop.native,
);
console.log("Verified benchmark package");
