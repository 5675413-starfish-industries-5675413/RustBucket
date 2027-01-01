// Read-only local audit. Do not import the application, execute a binary or unpack the archive.
import assert from "node:assert/strict";
import { realpathSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, join, relative } from "node:path";
const root = resolve(process.argv[2]);
const read = (p) => readFileSync(join(root, p));
const json = (p) => JSON.parse(read(p));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const summary = json("summary.json");
assert.equal(summary.schema, "rustbucket/losslesscut-qualification-v1");
assert.equal(summary.revision, "89a3d70d40ef6deaae8b7e72c283917b2289374e");
assert.equal(
  sha(read("upstream.tgz")),
  "1173631994d9050995a7d61610c449569a034441fd11e0575218af66654d7415",
);
assert.equal(summary.archive, sha(read("upstream.tgz")));
const files = readdirSync(join(root, "source"), {
  recursive: true,
  withFileTypes: true,
})
  .filter((f) => f.isFile())
  .map((f) => relative(join(root, "source"), join(f.parentPath, f.name)))
  .sort();
assert.equal(files.length, 400);
for (const file of files) {
  const digest = sha(read("source/" + file));
  assert.equal(
    sha(read("app/" + file)),
    digest,
    file + " changed after rollback",
  );
  if (
    file.endsWith(".test.ts") ||
    file.endsWith(".snap") ||
    file.includes("/test/fixtures/")
  ) {
    assert.equal(summary.preserved[file], digest);
    if (file.startsWith("src/main/"))
      assert.equal(sha(read("migrated-main/" + file.slice(9))), digest);
  }
}
const expected = files.filter((f) => f.endsWith(".test.ts"));
assert.equal(expected.length, 19);
for (const stage of ["original", "candidate", "disabled", "restored"]) {
  const report = json(stage + ".json");
  assert.deepEqual(
    report.testResults
      .map((t) => relative(realpathSync(join(root, "app")), t.name))
      .sort(),
    expected,
  );
  const names = report.testResults
    .flatMap((t) =>
      t.assertionResults.map((a) => {
        assert.equal(a.status, "passed");
        return (
          relative(realpathSync(join(root, "app")), t.name) + "#" + a.fullName
        );
      }),
    )
    .sort();
  assert.equal(names.length, 167);
  assert.equal(sha(JSON.stringify(names)), summary.counts.original.namesSha256);
  assert.equal(summary.counts[stage].passed, names.length);
  assert.equal(
    summary.counts[stage].namesSha256,
    summary.counts.original.namesSha256,
  );
  assert.equal(summary.counts[stage].native, stage === "candidate");
  assert.equal(
    read(stage + ".log").includes("RUSTBUCKET_NATIVE_INTERVAL"),
    stage === "candidate",
  );
}
assert.deepEqual(json("compare.log"), summary.comparison);
assert.equal(summary.comparison.comparisons, 4100);
const d = json("desktop.json");
assert.deepEqual(d, summary.desktop);
const dir = "desktop-checks/";
assert.equal(sha(read(dir + "LosslessCut-local.zip")), d.zip);
assert.equal(sha(read(dir + "fixture.mkv")), d.media);
assert.equal(sha(read(dir + "Local profile/fixture.mkv")), d.media);
const contents = "/LosslessCut.app/Contents/Resources/";
for (const app of [
  "package/mac-arm64",
  dir + "Clean install",
  "absent/mac-arm64",
]) {
  const base = app + contents;
  assert.equal(sha(read(base + "app.asar")), d.asar);
  const binary = base + "rustbucket/native.node";
  if (app.startsWith("absent")) assert.ok(!existsSync(join(root, binary)));
  else {
    assert.equal(sha(read(binary)), d.native);
    assert.equal(json(base + "rustbucket/build.json").sha256, d.native);
  }
}
assert.deepEqual(
  d.stages.map((s) => s.stage),
  ["default", "native", "restart", "missing"],
);
let scans = 0;
for (const stage of d.stages) {
  const lines = read(dir + stage.stage + ".log")
    .toString()
    .split("\n")
    .filter((l) => l.startsWith("RUSTBUCKET_RESULT "));
  assert.equal(lines.length, 1);
  const data = JSON.parse(lines[0].slice("RUSTBUCKET_RESULT ".length));
  assert.deepEqual(
    {
      stage: stage.stage,
      initial: data.initial,
      after: data.after,
      final: data.final,
    },
    stage,
  );
  assert.equal(data.packaged, true);
  const rust = stage.stage === "native";
  assert.equal(stage.initial.owner, rust ? "rust" : "typescript");
  assert.equal(
    stage.initial.reason,
    rust
      ? "verified"
      : stage.stage === "missing"
        ? "artifact-unavailable"
        : "default",
  );
  assert.equal(stage.after.owner, stage.initial.owner);
  assert.equal(stage.final.owner, "typescript");
  assert.equal(stage.after.skipped, 0);
  assert.equal(stage.final.calls, stage.after.calls);
  for (const mode of ["active", "rollback"]) {
    assert.deepEqual(
      data[mode].map(({ segments, progress }) => ({ segments, progress })),
      d.observations,
    );
    for (const scan of data[mode]) {
      assert.ok(rust && mode === "active" ? scan.calls > 0 : scan.calls === 0);
      scans++;
    }
  }
}
assert.equal(scans, 32);
assert.equal(d.scans, scans);
console.log(
  JSON.stringify({
    status: "audited",
    originalFiles: files.length,
    testsPerStage: 167,
    scans,
    nativeCalls: d.stages[1].after.calls,
    sha256: sha(read("summary.json")),
  }),
);
