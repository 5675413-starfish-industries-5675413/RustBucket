import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

// Mutate only a private copy of the record. All original evidence stays read-only.
const source = resolve(process.env.MIGRATION_ELECTRON);
test("the desktop audit detects changed test, runtime, fallback and archive claims", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "rustbucket-audit-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  for (const f of readdirSync(source))
    if (f !== "summary.json") symlinkSync(join(source, f), join(temp, f));
  const summary = JSON.parse(readFileSync(join(source, "summary.json")));
  function audit(record) {
    writeFileSync(join(temp, "summary.json"), JSON.stringify(record));
    return spawnSync(
      process.execPath,
      [join(import.meta.dirname, "audit.mjs"), temp],
      { encoding: "utf8", timeout: 30000 },
    );
  }
  const pass = audit(summary);
  assert.equal(pass.status, 0, pass.stderr);
  for (const change of [
    (s) => {
      s.counts.candidate.passed--;
    },
    (s) => {
      s.preserved["src/main/ffmpegUtil.test.ts"] = "changed";
    },
    (s) => {
      s.desktop.stages[1].after.calls = 0;
    },
    (s) => {
      s.desktop.stages[3].initial.owner = "rust";
    },
    (s) => {
      s.desktop.zip = "changed";
    },
  ]) {
    const copy = structuredClone(summary);
    change(copy);
    const failed = audit(copy);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /AssertionError/);
  }
});
