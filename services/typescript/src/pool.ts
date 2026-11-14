import { Worker } from "node:worker_threads";
import { ApiError } from "./errors.js";
export class DatabaseWorker {
  readonly worker: Worker;
  readonly ready: Promise<unknown>;
  readonly exit: Promise<number>;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (e: Error) => void }
  >();
  private next = 0;
  private failed = false;
  private closing = false;
  constructor(
    url: URL,
    data: Record<string, unknown>,
    onFailure: () => void,
    onMessage?: (message: Record<string, unknown>) => void,
  ) {
    this.worker = new Worker(url, { workerData: data });
    this.exit = new Promise((resolve) => this.worker.once("exit", resolve));
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("Worker readiness deadline"));
        void this.worker.terminate();
      }, 5000);
      const failure = () => {
        if (this.failed || this.closing) return;
        this.failed = true;
        clearTimeout(timer);
        reject(new Error("Worker unavailable"));
        for (const request of this.pending.values())
          request.reject(new ApiError("service_unavailable"));
        this.pending.clear();
        onFailure();
      };
      this.worker.on("error", failure);
      this.worker.on("exit", failure);
      this.worker.on("message", (message: Record<string, unknown>) => {
        if (message.type === "ready") {
          clearTimeout(timer);
          resolve(message.metadata);
        } else if (message.type === "result") {
          const request = this.pending.get(Number(message.id));
          if (!request) return;
          this.pending.delete(Number(message.id));
          if (message.error) {
            request.reject(new ApiError(String(message.error)));
            if (message.error === "service_unavailable") failure();
          } else request.resolve(message.value);
        } else onMessage?.(message);
      });
    });
  }
  request(data: Record<string, unknown>): Promise<unknown> {
    if (this.failed || this.closing)
      return Promise.reject(new ApiError("service_unavailable"));
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.worker.postMessage({ ...data, id });
      } catch {
        this.pending.delete(id);
        reject(new ApiError("service_unavailable"));
      }
    });
  }
  async close() {
    this.closing = true;
    if (this.failed) {
      await this.worker.terminate();
      return;
    }
    this.worker.postMessage({ op: "close" });
    await this.exit;
  }
  async terminate() {
    await this.worker.terminate();
  }
}
