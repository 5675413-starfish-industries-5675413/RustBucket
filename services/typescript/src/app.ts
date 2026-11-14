import Fastify from "fastify";
import { setTimeout as delay } from "node:timers/promises";
import { Budget } from "./admission.js";
import { config, defaults } from "./config.js";
import { ApiError, errors } from "./errors.js";
import { validateBatch, validateQuery } from "./validation.js";
import { DatabaseWorker } from "./pool.js";
export interface Hooks {
  stopped?: () => void;
  barrier: (name: string, id: string) => Promise<void>;
  workerUrl?: URL;
  workerData?: Record<string, unknown>;
  workerMessage?: (message: Record<string, unknown>) => void;
}
export async function start(hooks?: Hooks) {
  const settings = config();
  let state: "starting" | "ready" | "draining" | "failed" = "starting";
  let stopping: Promise<void> | undefined;
  let fatalExit = false;
  const app = Fastify({
    logger: false,
    exposeHeadRoutes: false,
    return503OnClosing: false,
    bodyLimit: defaults.maxBodyBytes,
    requestTimeout: 15000,
    connectionTimeout: 15000,
  });
  const global = new Budget(defaults.maxActiveRequests),
    writes = new Budget(
      defaults.maxOutstandingWrites,
      defaults.maxOutstandingWriteBytes,
    ),
    reads = new Budget(defaults.maxOutstandingReads);
  const workers: DatabaseWorker[] = [];
  const emit = (event: string, extra: Record<string, unknown> = {}) =>
    console.error(JSON.stringify({ event, ...extra }));
  const failed = () => {
    if (state === "starting") return;
    if (state !== "failed") {
      fatalExit = true;
      state = "failed";
      emit("worker_failed");
      void shutdown(true);
    }
  };
  async function shutdown(fatal = false) {
    fatalExit ||= fatal;
    if (stopping) return stopping;
    if (state !== "failed") state = "draining";
    if (hooks) console.log(JSON.stringify({ event: "draining" }));
    stopping = (async () => {
      const deadline = setTimeout(() => {
        emit("shutdown_deadline", {
          outstandingWrites: writes.count,
          outstandingReads: reads.count,
          ambiguous: true,
        });
        process.exit(1);
      }, defaults.shutdownGraceMs);
      try {
        // Stop admission immediately; listener closure still allows accepted handlers to drain.
        const closed = app.close();
        while (writes.count || reads.count) await delay(5);
        await Promise.all(workers.map((worker) => worker.close()));
        emit("storage_closed");
        app.server.closeIdleConnections();
        await closed;
        clearTimeout(deadline);
        emit("stopped", { fatal: fatalExit });
        process.exitCode = fatalExit ? 1 : 0;
        hooks?.stopped?.();
      } catch {
        clearTimeout(deadline);
        emit("shutdown_failed");
        process.exit(1);
      }
    })();
    return stopping;
  }
  try {
    for (const role of ["writer", "reader"] as const) {
      const worker = new DatabaseWorker(
        hooks?.workerUrl ?? new URL(`./workers/${role}.js`, import.meta.url),
        { ...settings, role, ...hooks?.workerData },
        failed,
        hooks?.workerMessage,
      );
      workers.push(worker);
      const metadata = await worker.ready;
      emit("storage_ready", { role, metadata });
    }
  } catch (e) {
    await Promise.all(workers.map((worker) => worker.terminate()));
    throw e;
  }
  const [writer, reader] = workers as [DatabaseWorker, DatabaseWorker];
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) =>
    done(null, body),
  );
  app.setErrorHandler((error, req, reply) => {
    const code =
      error instanceof ApiError
        ? error.code
        : (error as { code?: string }).code === "FST_ERR_CTP_BODY_TOO_LARGE"
          ? "payload_too_large"
          : (error as { statusCode?: number }).statusCode === 400
            ? "bad_request"
            : "internal_error";
    const entry = errors[code]!;
    emit("request_error", {
      requestId: req.id,
      method: req.method,
      status: entry.status,
      code,
    });
    reply.code(entry.status).send({ error: { code, message: entry.message } });
  });
  app.addHook("onResponse", async (req, reply) => {
    emit("request_complete", {
      requestId: req.id,
      method: req.method,
      status: reply.statusCode,
      durationMs: reply.elapsedTime,
      writes: writes.count,
      writeBytes: writes.bytes,
      reads: reads.count,
    });
  });
  app.addHook("onRequest", async (req, reply) => {
    const release = global.acquire();
    if (!release) throw new ApiError("overloaded");
    let held = true;
    const settle = () => {
      if (held) {
        held = false;
        release();
      }
    };
    reply.raw.once("finish", settle);
    reply.raw.once("close", settle);
    if (state !== "ready") throw new ApiError("service_unavailable");
    const [path, rawQuery] = req.raw.url!.split("?");
    if (path !== "/health" && path !== "/v1/logs")
      throw new ApiError("not_found");
    const allowed = path === "/health" ? ["GET"] : ["GET", "POST"];
    if (!allowed.includes(req.method)) {
      reply.header("allow", allowed.join(", "));
      throw new ApiError("method_not_allowed");
    }
    if (path === "/v1/logs") await hooks?.barrier("before_parse", req.id);
    if (req.method === "POST") {
      const contentType = req.headers["content-type"] ?? "";
      if (
        req.headers["content-encoding"] !== undefined ||
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)
      )
        throw new ApiError("unsupported_media_type");
    }
    if ((path === "/health" || req.method === "POST") && rawQuery)
      throw new ApiError("bad_request");
  });
  app.get("/health", async () => ({ status: "ok" }));
  app.post("/v1/logs", async (req, reply) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const events = validateBatch(body);
    await hooks?.barrier("before_admission", req.id);
    if (state !== "ready") throw new ApiError("service_unavailable");
    const release = writes.acquire(body.byteLength);
    if (!release) throw new ApiError("overloaded");
    try {
      await hooks?.barrier("after_admission", req.id);
      await hooks?.barrier("writer_failure", req.id);
      if (hooks?.workerData?.fault === "writer_failure")
        await writer.terminate();
      await hooks?.barrier("reader_failure", req.id);
      if (hooks?.workerData?.fault === "reader_failure")
        await reader.terminate();
      if (state !== "ready" && state !== "draining")
        throw new ApiError("service_unavailable");
      const value = await writer.request({ op: "write", events });
      reply.code(201);
      return value;
    } finally {
      release();
    }
  });
  app.get("/v1/logs", async (req) => {
    const query = validateQuery(
      req.raw.url!.includes("?")
        ? req.raw.url!.slice(req.raw.url!.indexOf("?") + 1)
        : "",
    );
    if (state !== "ready") throw new ApiError("service_unavailable");
    const release = reads.acquire();
    if (!release) throw new ApiError("overloaded");
    try {
      await hooks?.barrier("after_read_admission", req.id);
      return await reader.request({ op: "read", query });
    } finally {
      release();
    }
  });
  app.setNotFoundHandler(() => {
    throw new ApiError("not_found");
  });
  state = "ready";
  try {
    await app.listen({ host: settings.host, port: settings.port });
  } catch (e) {
    await Promise.all(workers.map((worker) => worker.terminate()));
    throw e;
  }
  const address = app.server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing listener address");
  console.log(JSON.stringify({ event: "ready", port: address.port }));
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
  return { shutdown };
}
