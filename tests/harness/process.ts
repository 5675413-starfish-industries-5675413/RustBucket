import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

export interface Launch {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}
export function targetLaunch(): Launch {
  const target = process.env.RUSTBUCKET_TARGET ?? "typescript";
  if (!["typescript", "rust"].includes(target))
    throw new Error(`Invalid RUSTBUCKET_TARGET: ${target}`);
  const explicit = process.env.RUSTBUCKET_BINARY;
  if (target === "typescript")
    return {
      command: process.execPath,
      args: [resolve(explicit ?? "services/typescript/dist/main.js")],
    };
  return {
    command: resolve(explicit ?? "target/release/rustbucket"),
    args: [],
  };
}
export class Service {
  readonly child: ChildProcess;
  readonly directory: string;
  readonly db: string;
  readonly exit: Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>;
  readonly events: Record<string, unknown>[] = [];
  port = 0;
  diagnostics = "";
  private exited = false;
  private spawnError: Error | undefined;
  private ownsDirectory: boolean;
  private constructor(
    launch: Launch,
    directory: string,
    db: string,
    ownsDirectory: boolean,
  ) {
    this.directory = directory;
    this.db = db;
    this.ownsDirectory = ownsDirectory;
    this.child = spawn(launch.command, launch.args, {
      env: {
        ...process.env,
        ...launch.env,
        HOST: "127.0.0.1",
        PORT: "0",
        DB_PATH: db,
      },
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.exit = new Promise((resolveExit) => {
      this.child.once("error", (error) => {
        this.spawnError = error;
      });
      this.child.once("close", (code, signal) => {
        this.exited = true;
        resolveExit({ code, signal });
      });
    });
    this.child.stderr!.on("data", (data: Buffer) => {
      this.diagnostics = (this.diagnostics + data.toString()).slice(-16384);
    });
    createInterface({ input: this.child.stdout! }).on("line", (line) => {
      try {
        const event: unknown = JSON.parse(line);
        if (event && typeof event === "object" && !Array.isArray(event))
          this.events.push(event as Record<string, unknown>);
      } catch {
        this.diagnostics = (this.diagnostics + line + "\n").slice(-16384);
      }
      if (this.events.length > 1000) this.events.shift();
    });
  }
  static async start(
    launch = targetLaunch(),
    options: { db?: string; timeoutMs?: number } = {},
  ): Promise<Service> {
    const directory = await mkdtemp(join(tmpdir(), "rustbucket-"));
    const service = new Service(
      launch,
      directory,
      options.db ?? join(directory, "events.db"),
      true,
    );
    try {
      const event = await service.waitEvent(
        "ready",
        undefined,
        options.timeoutMs ?? 5000,
      );
      if (
        !Number.isInteger(event.port) ||
        Number(event.port) < 1 ||
        Number(event.port) > 65535
      )
        throw new Error("Invalid readiness port");
      service.port = Number(event.port);
      const health = await service.request("GET", "/health");
      if (
        health.status !== 200 ||
        JSON.stringify(health.body) !== '{"status":"ok"}'
      )
        throw new Error("Readiness health failed");
      return service;
    } catch (error) {
      await service.cleanup();
      throw error;
    }
  }
  async waitEvent(
    event: string,
    name?: string,
    timeoutMs = 5000,
  ): Promise<Record<string, unknown>> {
    const deadline = performance.now() + timeoutMs;
    while (performance.now() < deadline) {
      const index = this.events.findIndex(
        (x) => x.event === event && (name === undefined || x.name === name),
      );
      if (index >= 0) return this.events.splice(index, 1)[0]!;
      if (this.spawnError) throw this.spawnError;
      if (this.exited)
        throw new Error(`Service exited before ${event}: ${this.diagnostics}`);
      await delay(10);
    }
    throw new Error(
      `Service deadline waiting for ${event}${name ? ":" + name : ""}: ${this.diagnostics}`,
    );
  }
  release(barrier: Record<string, unknown>): void {
    this.child.stdin!.write(
      JSON.stringify({
        action: "release",
        name: barrier.name,
        requestId: barrier.requestId,
      }) + "\n",
    );
  }
  async request(
    method: string,
    path: string,
    body?: string | Uint8Array,
    headers?: Record<string, string>,
  ) {
    const response = await fetch(`http://127.0.0.1:${this.port}${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { body: typeof body === "string" ? body : Buffer.from(body) }),
      headers:
        headers ??
        (body === undefined ? {} : { "content-type": "application/json" }),
      signal: AbortSignal.timeout(7000),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      body: text ? (JSON.parse(text) as unknown) : null,
    };
  }
  signal(signal: NodeJS.Signals): void {
    if (this.exited || !this.child.pid) return;
    try {
      process.kill(
        process.platform === "win32" ? this.child.pid : -this.child.pid,
        signal,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  }
  async stop(signal: NodeJS.Signals = "SIGTERM", timeoutMs = 12000) {
    const deadline = performance.now() + timeoutMs;
    let signalError: unknown;
    try {
      this.signal(signal);
    } catch (error) {
      // Darwin can report EPERM for a group containing only unreaped zombies,
      // before Node receives exit/close. Require actual closure by the original
      // deadline; a denied signal against a live process must still fail.
      if (
        process.platform !== "darwin" ||
        (error as NodeJS.ErrnoException).code !== "EPERM"
      )
        throw error;
      signalError = error;
    }
    while (!this.exited && performance.now() < deadline) await delay(10);
    if (!this.exited) {
      if (signalError) throw signalError;
      this.signal("SIGKILL");
      await this.exit;
      throw new Error("Service failed to stop within deadline");
    }
    return this.exit;
  }
  async cleanup(): Promise<void> {
    try {
      if (!this.exited) await this.stop("SIGKILL", 2000);
    } finally {
      if (this.ownsDirectory && this.exited) {
        await rm(this.directory, { recursive: true, force: true });
        this.ownsDirectory = false;
      }
    }
  }
}
