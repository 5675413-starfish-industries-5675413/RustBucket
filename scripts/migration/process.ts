import { spawn } from "node:child_process";

export interface Execution {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  error: string | null;
}
// Trusted local programs only. Process groups and budgets are not an OS sandbox.
export async function execute(
  command: string[],
  cwd: string,
  stdin: string,
  timeoutMs: number,
  maxBytes: number,
): Promise<Execution> {
  if (process.platform === "win32")
    throw new Error("CLI v1 requires macOS or Linux process groups");
  return new Promise((resolve) => {
    const child = spawn(command[0]!, command.slice(1), {
      cwd,
      detached: true,
      shell: false,
      env: {
        PATH: process.env.PATH,
        LANG: "C",
        LC_ALL: "C",
        TZ: "UTC",
        HOME: cwd,
        TMPDIR: cwd,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let error: string | null = null,
      bytes = 0,
      finished = false;
    const stdout: Buffer[] = [],
      stderr: Buffer[] = [];
    const kill = () => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (
          code !== "ESRCH" &&
          !(process.platform === "darwin" && code === "EPERM")
        )
          error ??= `cleanup:${code}`;
      }
    };
    const interrupted = (signal: string) => () => {
      error ??= `interrupted:${signal}`;
      kill();
    };
    const onInt = interrupted("SIGINT"),
      onTerm = interrupted("SIGTERM");
    process.on("SIGINT", onInt);
    process.on("SIGTERM", onTerm);
    const finish = (code: number | null, signal: string | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(hard);
      process.off("SIGINT", onInt);
      process.off("SIGTERM", onTerm);
      resolve({
        code,
        signal,
        stdout: Buffer.concat(stdout).toString("base64"),
        stderr: Buffer.concat(stderr).toString("base64"),
        error,
      });
    };
    const timer = setTimeout(() => {
      error ??= "timeout";
      kill();
    }, timeoutMs);
    const hard = setTimeout(() => {
      error ??= "process-close-timeout";
      kill();
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      finish(null, null);
    }, timeoutMs + 2000);
    const collect = (into: Buffer[], data: Buffer) => {
      bytes += data.length;
      if (bytes > maxBytes) {
        error ??= "output-limit";
        kill();
      } else into.push(data);
    };
    child.stdout.on("data", (b: Buffer) => collect(stdout, b));
    child.stderr.on("data", (b: Buffer) => collect(stderr, b));
    child.on("error", (e) => {
      error ??= `spawn:${(e as NodeJS.ErrnoException).code ?? e.message}`;
    });
    child.on("exit", () => kill()); // Reap owned descendants, including inherited open pipes.
    child.on("close", finish);
    child.stdin.on("error", (e: NodeJS.ErrnoException) => {
      if (e.code !== "EPIPE") error ??= `stdin:${e.code}`;
    });
    child.stdin.end(stdin);
  });
}
