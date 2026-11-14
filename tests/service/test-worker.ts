import { parentPort, workerData } from "node:worker_threads";
import { runWorker } from "../../services/typescript/src/workers/core.js";
const flag = new Int32Array(workerData.control as SharedArrayBuffer);
runWorker(workerData.role as "writer" | "reader", (name, id) => {
  if (name !== workerData.fault) return;
  Atomics.store(flag, 0, 0);
  parentPort!.postMessage({ event: "barrier", name, requestId: id });
  if (Atomics.wait(flag, 0, 0, 10000) === "timed-out")
    throw new Error("Fault handshake timeout");
});
