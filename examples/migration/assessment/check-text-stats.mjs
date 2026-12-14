// Independent behavior checks shared by the original and replacement build gates.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const command = process.argv.slice(2);
assert.ok(command.length);
const dir = mkdtempSync(join(tmpdir(), "assessment-text-check-"));
let checks = 0;
function check(mode, input, code, stdout, stderr = "") {
  const r = spawnSync(command[0], [...command.slice(1), mode], {
    cwd: dir,
    input,
    encoding: "utf8",
    timeout: 5000,
    killSignal: "SIGKILL",
    maxBuffer: 16384,
  });
  assert.equal(r.error, undefined);
  assert.equal(r.signal, null);
  assert.equal(r.status, code);
  assert.equal(r.stdout, stdout);
  assert.equal(r.stderr, stderr);
  checks++;
}
try {
  check("stats", "", 0, "0 0 0\n");
  check("stats", "hello café\nnext\tword", 0, "21 1 4\n");
  check("read", "", 2, "", "io-error\n");
  check("write", "hello café\nnext\tword", 0, "21 1 4\n");
  check("read", "", 0, "21 1 4\n");
  check("unknown", "", 64, "", "usage: text-stats stats|write|read\n");
  console.log(JSON.stringify({ checks, status: "passed" }));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
