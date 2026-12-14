import assert from "node:assert/strict";
import { mkdir, readdir, realpath, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { digest, projectFile, readJson } from "./assessment.js";
import { auditHandoff, auditStatus } from "./handoff.js";
import { strictJson } from "./http-config.js";
import { HttpServer, semantic } from "./http-process.js";
import { auditHttp } from "./http-runner.js";
import { execute } from "./process.js";
import { provenance } from "./runner.js";
import { listen } from "./front-door.js";

async function qualified(dir: string) {
  const status = await auditStatus(dir);
  assert.equal(status.status, "checked", "A checked G3 status is required");
  const h = await auditHandoff(status.handoff.path);
  assert.equal(h.decisions.boundary, "http", "HTTP handoff required");
  const project = h.assessment.project;
  const record = status.evidence.replacement!;
  const report = await auditHttp(record.path);
  assert.equal(digest(report), record.sha256);
  const config = report.config;
  // G3 permits candidate edits during development. Adoption must pin even env and cwd.
  assert.deepEqual(
    await readJson(await projectFile(project, h.decisions.verification)),
    config,
    "HTTP launch configuration changed",
  );
  assert.equal(
    config.prepare,
    null,
    "Adoption requires separately provisioned state",
  );
  assert.ok(
    ["GET", "HEAD"].includes(config.readiness.probe.method),
    "Read-only readiness required",
  );
  for (const t of [config.original, config.candidate]) {
    assert.ok(
      t.cwd === "state" ||
        [...t.command, ...Object.values(t.env)].some((x) =>
          x.includes("{state}"),
        ),
      "Each owner must use component state",
    );
  }
  return {
    project,
    config,
    gate: digest(status),
    original: report.baseline!.report.provenance!.server,
    candidate: report.provenance!.server,
    inspector: report.provenance!.inspector,
  };
}
type Owner = "original" | "candidate";
export type Event = {
  component: string;
  event: string;
  owner: Owner | null;
  fallback: boolean;
  [key: string]: unknown;
};

export async function adopt(
  component: string,
  dir: string,
  directory: string,
  emit: (event: Event) => void,
) {
  assert.match(component, /^[a-z][a-z0-9-]{0,62}$/);
  const checked = await qualified(dir);
  const { config, project, gate } = checked;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const state = await realpath(directory);
  const lock = join(state, ".rustbucket-owner");
  await writeFile(lock, JSON.stringify({ component, pid: process.pid, gate }), {
    flag: "wx",
    mode: 0o600,
  });
  let server: HttpServer | undefined;
  let owner: Owner | null = null,
    fallback = false,
    blocked = false,
    closing = false;
  let switching: Promise<void> | undefined;
  let active = 0,
    drained: (() => void) | undefined;
  const status = () => ({
    component,
    owner,
    fallback,
    blocked,
    active,
    switching: !!switching,
    closing,
  });
  const log = (event: string, data: Record<string, unknown> = {}) =>
    emit({ component, event, owner, fallback, ...data });
  const expand = (v: string) =>
    v
      .replaceAll("{state}", () => state)
      .replaceAll("{project}", () => project)
      .replaceAll("{node}", () => process.execPath);
  async function command(name: Owner | "inspector") {
    const p = await provenance(config[name], project);
    assert.deepEqual(p, checked[name], name + " identity changed");
    return p.command.map(expand);
  }
  async function inspect() {
    const r = await execute(
      await command("inspector"),
      state,
      "",
      config.timeoutMs,
      config.maxBytes,
    );
    assert.ok(
      r.code === 0 && !r.error && !r.signal && !r.stderr,
      "Inspector failed",
    );
    const hash = digest(
      strictJson(
        new TextDecoder("utf8", { fatal: true }).decode(
          Buffer.from(r.stdout, "base64"),
        ),
      ),
    );
    log("inspected", { hash });
    return hash;
  }
  async function cleanup() {
    if (!server) return;
    await server.cleanup();
    server = undefined;
    owner = null;
  }
  async function stop() {
    if (!server) return;
    const before = await inspect();
    const exit = await server.stop("SIGTERM");
    await cleanup();
    assert.deepEqual(
      exit,
      { code: 0, signal: null },
      "Owner did not stop cleanly",
    );
    const after = await inspect();
    assert.equal(after, before, "State changed during shutdown");
    log("stopped", { hash: after });
    return after;
  }
  async function start(next: Owner, checkpoint?: string) {
    assert.ok(!server);
    const target = config[next];
    const child = new HttpServer(
      await command(next),
      target.cwd === "project" ? project : state,
      Object.fromEntries(
        Object.entries(target.env).map(([k, v]) => [k, expand(v)]),
      ),
      config,
      state,
    );
    server = child;
    const probe = await child.ready();
    assert.deepEqual(
      semantic(probe, config.readiness.probe.expect),
      config.readiness.probe.expect,
    );
    // Admission stays closed while the read-only adapter checks the quiescent owner.
    const after = await inspect();
    if (checkpoint !== undefined)
      assert.equal(after, checkpoint, "Startup changed inspected state");
    child.assertLive();
    owner = next;
    void child.closed.then(() => {
      if (server === child && !switching && !closing) {
        blocked = true;
        owner = null;
        log("owner-exited");
      }
    });
  }
  function drain() {
    return active === 0
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          drained = resolve;
        });
  }
  async function transfer(next: Owner) {
    log("draining", { next });
    await drain();
    if (next === "candidate") {
      try {
        assert.equal((await qualified(dir)).gate, gate);
      } catch {
        server!.assertLive();
        fallback = true;
        log("fallback", { reason: "gate-rejected" });
        return;
      }
    }
    const before = await stop();
    assert.ok(before);
    fallback = false;
    try {
      await start(next, before);
    } catch (e) {
      if (next !== "candidate") throw e;
      await cleanup();
      assert.equal(
        await inspect(),
        before,
        "Unsafe fallback: inspected state changed",
      );
      await start("original", before);
      fallback = true;
      log("fallback", { reason: "candidate-startup" });
      return;
    }
    log(next === "candidate" ? "enabled" : "rolled-back");
  }
  async function select(next: Owner) {
    assert.ok(next === "candidate" || next === "original");
    assert.ok(
      !blocked && !closing && !switching,
      "Component unavailable or switching",
    );
    server!.assertLive();
    if (next === owner) {
      if (next === "original") fallback = false;
      log("unchanged");
      return status();
    }
    switching = transfer(next);
    try {
      await switching;
    } catch (e) {
      blocked = true;
      log("blocked", { next });
      await cleanup();
      throw e;
    } finally {
      switching = undefined;
    }
    return status();
  }
  async function shutdown() {
    closing = true;
    await switching?.catch(() => {});
    await drain();
    try {
      const hash = await stop();
      if (blocked || !hash)
        throw new Error("Blocked component requires state review");
      await unlink(lock);
      log("closed", { hash });
      return hash;
    } catch (e) {
      await cleanup();
      log("lock-retained");
      throw e;
    }
  }
  let listener: Awaited<ReturnType<typeof listen>>;
  try {
    const existing = (await readdir(state)).some(
      (name) => name !== ".rustbucket-owner",
    );
    await start("original", existing ? await inspect() : undefined);
    listener = await listen(
      config,
      () => {
        if (!server || !owner || switching || blocked || closing || active >= 8)
          return;
        server.assertLive();
        active++;
        return {
          server,
          owner,
          fallback,
          release() {
            if (--active === 0) {
              drained?.();
              drained = undefined;
            }
          },
        };
      },
      log,
    );
    log("listening", { port: listener.port, gate });
  } catch (e) {
    await cleanup();
    log("lock-retained");
    throw e;
  }
  let closed: Promise<string> | undefined;
  function close() {
    if (!closed) {
      listener.close();
      closed = shutdown();
    }
    return closed;
  }
  return { port: listener.port, status, select, close };
}
