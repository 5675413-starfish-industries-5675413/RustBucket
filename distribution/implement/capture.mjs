import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { spawn } from "node:child_process";
import { constants } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { host, digest } from "./profile.mjs";
import { auditWorkflow } from "./workflow.mjs";
import { read } from "../opportunity/scan.mjs";

export const day = 86400000;
const maxCount = 100000000;
// Use the system monotonic clock on supported Darwin/Linux hosts.
// An origin change (including a reboot) invalidates the observation.
const tick = () => Number(process.hrtime.bigint() / 1000000n);
const hash = (x) => digest(JSON.stringify(x));
const path = (dir) => join(dir, "counts.sqlite");
const privateMode = (stat) =>
  stat.uid === process.getuid() && (stat.mode & 0o077) === 0;
export function pinned(file, pin, max = 65536) {
  const bytes = read(file, max);
  assert.equal(digest(bytes), pin, "invalid input pin");
  return JSON.parse(bytes);
}
export function workflowReport(file, pin) {
  const r = pinned(file, pin, 16777216);
  auditWorkflow(file, pin);
  assert.ok(r.tests.original.failed === 0 && r.jobs.length <= 16);
  const names = r.jobs.map((j) => j.spec.id);
  assert.ok(
    new Set(names).size === names.length &&
      names.every((k) => /^[a-z][a-z0-9-]{0,47}$/.test(k)),
  );
  return r;
}
function fresh(dir, name, value) {
  const bytes = JSON.stringify(value) + "\n";
  writeFileSync(join(dir, name), bytes, { flag: "wx", mode: 0o600 });
  return digest(bytes);
}
export function start(dir, file, receipt, flag) {
  assert.ok(
    ["--opt-in-production", "--opt-in-rehearsal"].includes(flag),
    "explicit opt-in required",
  );
  const report = workflowReport(file, receipt);
  assert.deepEqual(host(), report.machine, "capture host mismatch");
  const session = {
    schema: "rustbucket/session-v1",
    id: randomUUID(),
    kind: flag.slice(9),
    receipt,
    host: hash(host()),
    jobs: report.jobs.map((j) => j.spec.id),
    start: Date.now(),
    tick: tick(),
  };
  mkdirSync(dir, { mode: 0o700 });
  const pin = fresh(dir, "session.json", session);
  writeFileSync(path(dir), "", { flag: "wx", mode: 0o600 });
  const db = new DatabaseSync(path(dir));
  try {
    db.exec(
      "BEGIN IMMEDIATE; CREATE TABLE state(pin TEXT PRIMARY KEY,closed INTEGER NOT NULL) STRICT; CREATE TABLE counts(job TEXT PRIMARY KEY,pending INTEGER NOT NULL,ok INTEGER NOT NULL,failed INTEGER NOT NULL,totalMs INTEGER NOT NULL) STRICT",
    );
    db.prepare("INSERT INTO state VALUES (?,0)").run(pin);
    for (const job of session.jobs)
      db.prepare("INSERT INTO counts VALUES (?,0,0,0,0)").run(job);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
  return { pin, kind: session.kind, jobs: session.jobs };
}
function transaction(dir, pin, fn) {
  const folder = lstatSync(dir),
    file = lstatSync(path(dir));
  assert.ok(
    folder.isDirectory() &&
      privateMode(folder) &&
      file.isFile() &&
      privateMode(file) &&
      file.nlink === 1,
    "private capture directory required",
  );
  const session = pinned(join(dir, "session.json"), pin);
  assert.equal(session.host, hash(host()), "capture host mismatch");
  const db = new DatabaseSync(path(dir), { timeout: 5000 });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE");
    const state = db.prepare("SELECT closed FROM state WHERE pin=?").get(pin);
    assert.equal(state?.closed, 0, "invalid or closed session");
    const result = fn(db, session);
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}
function windowMs(session, now) {
  const ms = now - session.start;
  assert.ok(
    ms >= 0 && ms <= 90 * day && Math.abs(ms - (tick() - session.tick)) <= 5000,
    "clock drift, reboot or expired capture",
  );
  return ms;
}
export async function run(dir, pin, job, sep, exe, ...args) {
  assert.ok(sep === "--" && exe, "expected -- COMMAND [ARG...]");
  transaction(dir, pin, (db, session) => {
    windowMs(session, Date.now());
    assert.equal(
      db
        .prepare(
          "UPDATE counts SET pending=pending+1 WHERE job=? AND pending<1024 AND ok+failed+pending<?",
        )
        .run(job, maxCount).changes,
      1,
      "unknown job or capture limit",
    );
  });
  const start = process.hrtime.bigint();
  const status = await new Promise((resolve) => {
    let child;
    try {
      child = spawn(exe, args, { stdio: "inherit", shell: false });
    } catch {
      resolve(127);
      return;
    }
    const handlers = ["SIGINT", "SIGTERM", "SIGHUP"].map((sig) => {
      const handler = () => child.kill(sig);
      process.on(sig, handler);
      return () => process.off(sig, handler);
    });
    child.on("error", () => {
      if (!child.pid) resolve(127);
    });
    child.once("close", (code, signal) => {
      for (const off of handlers) off();
      resolve(code ?? 128 + (constants.signals[signal] ?? 0));
    });
  });
  const ms = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
  try {
    transaction(dir, pin, (db) => {
      assert.ok(ms <= day, "job exceeded one day");
      assert.equal(
        db
          .prepare(
            "UPDATE counts SET pending=pending-1,ok=ok+?,failed=failed+?,totalMs=totalMs+? WHERE job=? AND pending>0",
          )
          .run(Number(status === 0), Number(status !== 0), ms, job).changes,
        1,
      );
    });
  } catch {
    // Never turn a successful side effect into a signal to retry.
    console.error(
      "Capture finalization failed. Discard this window. Do not rerun the job.",
    );
  }
  return status;
}
export function stop(dir, pin) {
  const summary = transaction(dir, pin, (db, session) => {
    const ended = Date.now(),
      durationMs = windowMs(session, ended);
    assert.ok(durationMs > 0);
    const counts = db.prepare("SELECT * FROM counts ORDER BY rowid").all();
    assert.ok(
      counts.every((x) => x.pending === 0),
      "unfinished jobs",
    );
    db.exec("UPDATE state SET closed=1");
    return {
      schema: "rustbucket/capture-v1",
      kind: session.kind,
      session: pin,
      receipt: session.receipt,
      host: session.host,
      ended,
      durationMs,
      counts: counts.map(({ job, ok, failed, totalMs }) => ({
        job,
        ok,
        failed,
        totalMs,
      })),
    };
  });
  return { pin: fresh(dir, "capture.json", summary), kind: summary.kind };
}
export function validateCapture(summary, receipt, report) {
  assert.equal(summary.schema, "rustbucket/capture-v1");
  assert.equal(summary.receipt, receipt);
  assert.equal(summary.host, hash(report.machine));
  assert.match(summary.session, /^[0-9a-f]{64}$/);
  assert.ok(["production", "rehearsal"].includes(summary.kind));
  const valid = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  assert.ok(
    valid(summary.ended, Number.MAX_SAFE_INTEGER) &&
      valid(summary.durationMs, 90 * day) &&
      summary.durationMs > 0 &&
      summary.ended >= summary.durationMs,
  );
  assert.deepEqual(
    summary.counts.map((c) => c.job),
    report.jobs.map((j) => j.spec.id),
  );
  for (const c of summary.counts) {
    const { job, ok, failed, totalMs } = c;
    assert.deepEqual(c, { job, ok, failed, totalMs });
    assert.ok(
      valid(ok, maxCount) &&
        valid(failed, maxCount - ok) &&
        valid(
          totalMs,
          (ok + failed) * Math.min(day, summary.durationMs + 5000),
        ),
    );
  }
}
