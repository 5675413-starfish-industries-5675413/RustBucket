import { parentPort, workerData } from "node:worker_threads";
import { openStorage } from "./storage.js";
import { querySql, type LogEvent, type Query } from "../validation.js";
export interface WorkerHook {
  (name: string, id: number): void;
}
export function runWorker(
  role: "writer" | "reader",
  hook: WorkerHook = () => {},
) {
  const port = parentPort!;
  const { db, metadata } = openStorage(
    workerData.db,
    workerData.schema,
    role === "reader",
  );
  const insert =
    role === "writer"
      ? db.prepare(
          "INSERT INTO logs (id,timestamp_ms,service,level,message) VALUES (?,?,?,?,?)",
        )
      : undefined;
  port.postMessage({ type: "ready", metadata });
  port.on(
    "message",
    (message: {
      id: number;
      op: string;
      events?: LogEvent[];
      query?: Query;
    }) => {
      if (message.op === "close") {
        db.close();
        port.close();
        return;
      }
      try {
        if (role === "writer") {
          db.exec("BEGIN IMMEDIATE");
          try {
            for (const [i, e] of message.events!.entries()) {
              insert!.run(e.id, e.timestamp_ms, e.service, e.level, e.message);
              if (i === 0) hook("during_transaction", message.id);
            }
            db.exec("COMMIT");
          } catch (e) {
            if (db.inTransaction) db.exec("ROLLBACK");
            throw e;
          }
          hook("after_commit", message.id);
          port.postMessage({
            type: "result",
            id: message.id,
            value: { accepted: message.events!.length },
          });
        } else {
          const { sql, params } = querySql(message.query!);
          const rows = db.prepare(sql).all(...params) as LogEvent[];
          port.postMessage({
            type: "result",
            id: message.id,
            value: {
              events: rows.map(({ timestamp_ms, ...e }) => ({
                ...e,
                timestamp: new Date(timestamp_ms).toISOString(),
              })),
            },
          });
        }
      } catch (e) {
        const code = (e as { code?: string }).code;
        port.postMessage({
          type: "result",
          id: message.id,
          error:
            code === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
            code === "SQLITE_CONSTRAINT_UNIQUE"
              ? "duplicate_event_id"
              : "service_unavailable",
        });
      }
    },
  );
}
