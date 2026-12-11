import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { request } from "node:http";
import { isDeepStrictEqual } from "node:util";
import { StringDecoder } from "node:string_decoder";
import { setTimeout as delay } from "node:timers/promises";
import {
  strictJson,
  type HttpConfig,
  type RequestSpec,
  type ResponseContract,
} from "./http-config.js";

export interface RawResponse {
  status: number;
  headers: string[];
  bodyBase64: string;
}
export interface Exit {
  code: number | null;
  signal: string | null;
}
export function semantic(raw: RawResponse, contract: ResponseContract) {
  assert.ok(
    Number.isInteger(raw.status) &&
      Array.isArray(raw.headers) &&
      raw.headers.length % 2 === 0,
  );
  const actual: Record<string, string | null> = Object.create(null);
  for (const [key, expected] of Object.entries(contract.headers)) {
    const values: string[] = [];
    for (let i = 0; i < raw.headers.length; i += 2)
      if (raw.headers[i]!.toLowerCase() === key)
        values.push(raw.headers[i + 1]!);
    let value = values.length ? values.join(", ") : null;
    if (
      expected === "$json" &&
      value !== null &&
      /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(value)
    )
      value = "$json";
    actual[key] = value;
  }
  assert.equal(
    Buffer.from(raw.bodyBase64, "base64").toString("base64"),
    raw.bodyBase64,
  );
  const body =
    "json" in contract.body
      ? {
          json: strictJson(
            new TextDecoder("utf-8", { fatal: true }).decode(
              Buffer.from(raw.bodyBase64, "base64"),
            ),
          ),
        }
      : { base64: raw.bodyBase64 };
  return {
    status: raw.status,
    headers: Object.fromEntries(Object.entries(actual)),
    body,
  };
}
export async function httpRequest(
  port: number,
  spec: RequestSpec,
  timeoutMs: number,
  maxBytes: number,
): Promise<RawResponse> {
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const body = Buffer.from(spec.bodyBase64, "base64");
  assert.ok(body.length <= maxBytes, "Request byte limit");
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method: spec.method,
        path: spec.path,
        headers: spec.headers,
        agent: false,
      },
      (res) => {
        const buffers: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > maxBytes) res.destroy(new Error("Response byte limit"));
          else buffers.push(chunk);
        });
        res.on("error", fail);
        res.on("end", () => {
          clearTimeout(timer);
          resolve({
            status: res.statusCode!,
            headers: res.rawHeaders,
            bodyBase64: Buffer.concat(buffers).toString("base64"),
          });
        });
      },
    );
    const timer = setTimeout(
      () => req.destroy(new Error("HTTP request deadline")),
      timeoutMs,
    );
    function fail(e: Error) {
      clearTimeout(timer);
      reject(e);
    }
    req.on("error", fail);
    req.end(body);
  });
}
export class HttpServer {
  readonly child: ChildProcessWithoutNullStreams;
  readonly closed: Promise<Exit>;
  private exitValue: Exit | undefined;
  private failure: string | null = null;
  private readyPort: number | undefined;
  private stdout: Buffer[] = [];
  private stderr: Buffer[] = [];
  private bytes = 0;
  private line = "";
  private decoder = new StringDecoder("utf8");
  private stopping = false;
  private readonly onInt = () => this.interrupt("SIGINT");
  private readonly onTerm = () => this.interrupt("SIGTERM");
  constructor(
    command: string[],
    cwd: string,
    env: Record<string, string>,
    private readonly config: HttpConfig,
    state = cwd,
  ) {
    if (process.platform === "win32")
      throw new Error("HTTP v1 requires macOS/Linux process groups");
    this.child = spawn(command[0]!, command.slice(1), {
      cwd,
      detached: true,
      shell: false,
      env: {
        PATH: process.env.PATH,
        LANG: "C",
        LC_ALL: "C",
        TZ: "UTC",
        HOME: state,
        TMPDIR: state,
        ...env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.closed = new Promise((resolve) => {
      this.child.on("error", (e) => {
        this.failure ??= `spawn:${(e as NodeJS.ErrnoException).code ?? e.message}`;
      });
      this.child.on("exit", () => {
        if (!this.stopping) this.failure ??= "Server exited unexpectedly";
        this.kill("SIGKILL");
      });
      this.child.on("close", (code, signal) => {
        this.exitValue = { code, signal };
        process.off("SIGINT", this.onInt);
        process.off("SIGTERM", this.onTerm);
        resolve(this.exitValue);
      });
    });
    this.child.stdin.on("error", () => {});
    this.child.stdin.end();
    this.child.stdout.on("data", (b: Buffer) => this.collect(b, true));
    this.child.stderr.on("data", (b: Buffer) => this.collect(b, false));
    process.on("SIGINT", this.onInt);
    process.on("SIGTERM", this.onTerm);
  }
  private interrupt(signal: string) {
    this.failure ??= `interrupted:${signal}`;
    this.kill("SIGKILL");
  }
  private kill(signal: NodeJS.Signals) {
    if (!this.child.pid || this.exitValue) return;
    try {
      process.kill(-this.child.pid, signal);
    } catch (e) {
      const c = (e as NodeJS.ErrnoException).code;
      if (c !== "ESRCH" && !(process.platform === "darwin" && c === "EPERM"))
        this.failure ??= `signal:${c}`;
    }
  }
  private collect(b: Buffer, out: boolean) {
    this.bytes += b.length;
    if (this.bytes > this.config.maxBytes) {
      this.failure ??= "Server output byte limit";
      this.kill("SIGKILL");
      return;
    }
    (out ? this.stdout : this.stderr).push(b);
    if (!out || this.readyPort !== undefined) return;
    this.line += this.decoder.write(b);
    let i: number;
    while ((i = this.line.indexOf("\n")) >= 0) {
      const line = this.line.slice(0, i);
      this.line = this.line.slice(i + 1);
      let event: unknown;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (!event || typeof event !== "object" || Array.isArray(event)) continue;
      const e = event as Record<string, unknown>;
      if (
        Object.entries(this.config.readiness.match).every(([k, v]) =>
          isDeepStrictEqual(e[k], v),
        )
      ) {
        const port = e[this.config.readiness.portKey];
        if (
          !Number.isInteger(port) ||
          Number(port) < 1 ||
          Number(port) > 65535
        ) {
          this.failure ??= "Invalid readiness port";
          this.kill("SIGKILL");
          return;
        }
        this.readyPort = Number(port);
      }
    }
  }
  assertLive() {
    if (this.failure) throw new Error(this.failure);
    if (this.exitValue) throw new Error("Server is not running");
  }
  async ready() {
    const deadline = performance.now() + this.config.timeoutMs;
    while (this.readyPort === undefined && performance.now() < deadline) {
      this.assertLive();
      await delay(10);
    }
    this.assertLive();
    assert.ok(this.readyPort !== undefined, "Readiness deadline");
    return this.send(this.config.readiness.probe);
  }
  async send(spec: RequestSpec) {
    this.assertLive();
    assert.ok(this.readyPort !== undefined);
    const raw = await httpRequest(
      this.readyPort,
      spec,
      this.config.timeoutMs,
      this.config.maxBytes,
    );
    this.assertLive();
    return raw;
  }
  async stop(signal: "SIGTERM" | "SIGKILL"): Promise<Exit> {
    if (!this.stopping) this.assertLive();
    this.stopping = true;
    this.kill(signal);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () =>
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Server shutdown deadline")),
          this.config.timeoutMs,
        );
      });
    try {
      const exit = await Promise.race([this.closed, wait()]);
      if (this.failure) throw new Error(this.failure);
      return exit;
    } finally {
      clearTimeout(timer);
    }
  }
  async cleanup() {
    this.stopping = true;
    this.kill("SIGKILL");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.closed,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Server cleanup deadline")),
            2000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
      process.off("SIGINT", this.onInt);
      process.off("SIGTERM", this.onTerm);
      if (!this.exitValue) {
        this.child.stdin.destroy();
        this.child.stdout.destroy();
        this.child.stderr.destroy();
        this.child.unref();
      }
    }
  }
  diagnostic() {
    return {
      stdout: Buffer.concat(this.stdout).toString("base64"),
      stderr: Buffer.concat(this.stderr).toString("base64"),
      exit: this.exitValue ?? null,
      error: this.failure,
    };
  }
}
