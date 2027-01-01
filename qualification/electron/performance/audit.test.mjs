// Exercise the on-disk reader using disposable copies of an accepted campaign.
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { sha } from "./protocol.mjs";
const source = resolve(process.env.MIGRATION_ELECTRON_PROFILE, "adoption");
function run(dir) {
  execFileSync(
    process.execPath,
    [join(import.meta.dirname, "run.mjs"), "audit", dir],
    { stdio: "pipe" },
  );
}
test("unmodified campaign audits", () => run(source));
for (const [name, edit] of Object.entries({
  "changed power": ({ trial }) =>
    (trial.end.source = trial.end.source === "AC" ? "Battery" : "AC"),
  "wrong native owner": ({ trial }) => (trial.after.owner = "typescript"),
  "truncated pair": ({ index }) => index.rows.pop(),
  "changed latency": ({ trial }) => (trial.rows[0].ms += 500),
  "changed decision": ({ report }) => (report.decision = "unverified"),
  "modified detector metadata": ({ dir }) =>
    writeFileSync(join(dir, "meeting.metadata"), ""),
  "invalid marker": ({ dir }) => writeFileSync(join(dir, "invalid.json"), "{}"),
})) {
  test("reject " + name + " after rebuilding row checksums", () => {
    const dir = mkdtempSync(join(tmpdir(), "rb-check-"));
    try {
      const read = (f) => JSON.parse(readFileSync(join(dir, f)));
      const write = (f, x) =>
        writeFileSync(join(dir, f), JSON.stringify(x) + "\n");
      for (const f of [
        "manifest.json",
        "index.json",
        "report.json",
        "media.json",
        "meeting.metadata",
        "speech.metadata",
        "dense.metadata",
      ])
        copyFileSync(join(source, f), join(dir, f));
      const index = read("index.json");
      function copy(f) {
        assert.match(f, /^\d+-\d+-(rust|typescript|interrupted)\.json$/);
        copyFileSync(join(source, f), join(dir, f));
      }
      for (const [f] of index.rows) copy(f);
      for (const [f] of index.interruptions) {
        copy(f);
        for (const [discard] of read(f).discarded) copy(discard);
      }
      const row = index.rows[1],
        trial = read(row[0]),
        report = read("report.json");
      edit({ dir, index, trial, report });
      write(row[0], trial);
      row[1] = sha(readFileSync(join(dir, row[0])));
      write("index.json", index);
      write("report.json", report);
      assert.throws(
        () => run(dir),
        (e) => e.status === 1 && e.stderr.toString().includes("AssertionError"),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
