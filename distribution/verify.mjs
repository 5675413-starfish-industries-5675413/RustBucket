import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  realpathSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, delimiter, sep } from "node:path";
const pack = resolve(process.argv[2]);
const read = (p) => JSON.parse(readFileSync(p));
const metadata = read(join(pack, "pack.json"));
const tgz = join(pack, metadata.filename);
assert.equal(
  "sha512-" + createHash("sha512").update(readFileSync(tgz)).digest("base64"),
  metadata.integrity,
);
const cwd = realpathSync(mkdtempSync(join(tmpdir(), "rustbucket-install-")));
assert.ok(!cwd.startsWith(process.cwd() + sep));
console.log("Fresh installation", cwd);
const path = (name) => join(cwd, name);
writeFileSync(
  path("package.json"),
  JSON.stringify({ name: "isolated-consumer", private: true }),
);
const bin = path("node_modules/.bin");
const env = { ...process.env, PATH: bin + delimiter + process.env.PATH };
delete env.NODE_PATH;
delete env.NODE_OPTIONS;
function run(name, args, input = "") {
  return execFileSync(name, args, {
    cwd,
    env,
    input,
    stdio: ["pipe", "pipe", "inherit"],
    encoding: "utf8",
    timeout: 360000,
    maxBuffer: 4194304,
  });
}
run("npm", [
  "install",
  "--ignore-scripts",
  "--no-audit",
  "--no-fund",
  "--cache",
  path("cache"),
  tgz,
  "pnpm@10.28.0",
]);
const installed = path("node_modules/@rustbucket/migration");
assert.equal(realpathSync(installed), installed);
const manifest = read(join(installed, "package.json"));
assert.equal(manifest.version, metadata.version);
for (const [name, rel] of Object.entries(manifest.bin)) {
  assert.equal(realpathSync(join(bin, name)), join(installed, rel));
}
const qualified = JSON.parse(run("rustbucket-qualify", ["evidence"]));
assert.equal(qualified.gate, "checked");
assert.equal(qualified.candidate.comparison.checked, 10206);
assert.equal(qualified.adoption.rollback, "passed");
assert.equal(
  JSON.parse(run("rustbucket-assess", ["audit", "evidence/checked"])).stage,
  "checked",
);
assert.equal(
  JSON.parse(run("rustbucket-http", ["audit", "evidence/candidate"]))
    .observations,
  14,
);
const events = run(
  "rustbucket-adopt",
  ["posts", "evidence/checked", "evidence/live"],
  "status\nenable\ndisable\nquit\n",
)
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s));
assert.deepEqual(
  events.filter((e) => e.event === "status").map((e) => e.owner),
  ["original", "candidate", "original"],
);
assert.equal(events.at(-1).hash, qualified.adoption.digest);
assert.ok(!existsSync(path("evidence/live/.rustbucket-owner")));
const target = {
  command: ["{node}", "{project}/sample.mjs"],
  sources: ["sample.mjs"],
};
writeFileSync(path("sample.mjs"), "console.log(process.argv[2].toUpperCase())");
writeFileSync(
  path("sample.json"),
  JSON.stringify({
    schema: "rustbucket/migration-cli-v1",
    project: ".",
    original: target,
    candidate: target,
    timeoutMs: 2000,
    maxBytes: 1024,
    obligations: ["output"],
    scenarios: [
      {
        id: "cli",
        covers: ["output"],
        files: {},
        steps: [
          {
            args: ["hello"],
            stdin: "",
            expect: { code: 0, stdout: "HELLO\n", stderr: "", files: {} },
          },
        ],
      },
    ],
  }),
);
for (const args of [
  ["record", "sample.json", "recorded"],
  ["check", "sample.json", "recorded", "compared"],
  ["audit", "compared"],
]) {
  assert.equal(JSON.parse(run("rustbucket-command", args)).observations, 1);
}
const summary = {
  schema: "rustbucket/install-v1",
  name: metadata.name,
  version: metadata.version,
  integrity: metadata.integrity,
  commands: Object.keys(manifest.bin),
  qualification: qualified,
};
const evidence = join(pack, "verified");
cpSync(path("evidence"), evidence, {
  recursive: true,
  filter: (src) =>
    !["app", "pnpm-store", "json-server.tar.gz"].includes(
      src.split(sep).at(-1),
    ),
});
writeFileSync(
  join(evidence, "install.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
writeFileSync(
  join(evidence, "restart.json"),
  JSON.stringify(events, null, 2) + "\n",
);
console.log(JSON.stringify(summary));
