import { createInterface } from "node:readline";
import { start } from "../../services/typescript/src/app.js";
const fault = process.env.RUSTBUCKET_FAULT ?? "";
const waiting = new Map<string, () => void>();
const control = new SharedArrayBuffer(4);
const flag = new Int32Array(control);
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  try {
    const message = JSON.parse(line) as {
      action: string;
      name: string;
      requestId: string | number;
    };
    if (message.action !== "release") return;
    const key = `${message.name}:${message.requestId}`;
    const release = waiting.get(key);
    if (release) {
      waiting.delete(key);
      release();
    } else {
      Atomics.store(flag, 0, 1);
      Atomics.notify(flag, 0);
    }
  } catch {
    process.exitCode = 1;
  }
});
try {
  await start({
    stopped: () => {
      input.close();
      process.stdin.destroy();
    },
    barrier: async (name, id) => {
      if (name !== fault) return;
      await new Promise<void>((resolve) => {
        waiting.set(`${name}:${id}`, resolve);
        console.log(JSON.stringify({ event: "barrier", name, requestId: id }));
      });
    },
    workerUrl: new URL("./test-worker.js", import.meta.url),
    workerData: { fault, control },
    workerMessage: (message) => {
      if (message.event === "barrier") console.log(JSON.stringify(message));
    },
  });
} catch {
  console.error(JSON.stringify({ event: "startup_failed" }));
  input.close();
  process.stdin.destroy();
  process.exitCode = 1;
}
