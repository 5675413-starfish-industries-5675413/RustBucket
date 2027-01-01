// Exercise an installed CLI from independent concurrent writers. Local fixtures only.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chmodSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const root = process.argv[2];
const folder = mkdtempSync(join(tmpdir(), "rb-window-"));
const exec = promisify(execFile);
const call = (...args) =>
  exec("rustbucket-implement", args, { timeout: 30000 });
async function open(dir) {
  const { pin } = JSON.parse(readFileSync(join(root, "sql.json")));
  const result = await call(
    "capture-start",
    dir,
    join(root, "sql/evidence.json"),
    pin,
    "--opt-in-rehearsal",
  );
  return JSON.parse(result.stdout).pin;
}
try {
  const dir = join(folder, "shared"),
    pin = await open(dir);
  await Promise.all(
    Array.from({ length: 12 }, () =>
      call(
        "capture-run",
        dir,
        pin,
        "mysql",
        "--",
        process.execPath,
        "-e",
        "setTimeout(()=>{},40)",
      ),
    ),
  );
  await call("capture-stop", dir, pin);
  const [row] = JSON.parse(readFileSync(join(dir, "capture.json"))).counts;
  assert.equal(row.ok, 12);
  assert.equal(row.failed, 0);
  const fault = join(folder, "incomplete"),
    badPin = await open(fault);
  const marker = join(folder, "side-effect");
  // Change permissions inside the fixture to interrupt accounting after a side effect.
  const child =
    "const fs=require('node:fs');fs.appendFileSync(process.argv[1],'once');fs.chmodSync(process.argv[2],0o755)";
  const result = await call(
    "capture-run",
    fault,
    badPin,
    "mysql",
    "--",
    process.execPath,
    "-e",
    child,
    marker,
    fault,
  );
  assert.match(result.stderr, /Discard this window/);
  assert.equal(readFileSync(marker, "utf8"), "once");
  chmodSync(fault, 0o700);
  await assert.rejects(call("capture-stop", fault, badPin), /unfinished jobs/);
  console.log(
    JSON.stringify({
      writers: row.ok,
      failed: row.failed,
      postDispatchFailure: "preserved-status",
      sideEffects: 1,
      invalidWindow: "rejected",
    }),
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
