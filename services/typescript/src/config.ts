import { readFileSync } from "node:fs";
import { resolve } from "node:path";
export const defaults = JSON.parse(
  readFileSync("spec/runtime-defaults.json", "utf8"),
) as {
  host: string;
  port: number;
  maxBodyBytes: number;
  maxBatchEvents: number;
  maxActiveRequests: number;
  maxOutstandingWrites: number;
  maxOutstandingWriteBytes: number;
  maxOutstandingReads: number;
  busyTimeoutMs: number;
  shutdownGraceMs: number;
};
export function config(env = process.env) {
  const port = env.PORT === undefined ? defaults.port : Number(env.PORT);
  if (
    (env.PORT !== undefined && !/^(0|[1-9][0-9]*)$/.test(env.PORT)) ||
    !Number.isInteger(port) ||
    port < 0 ||
    port > 65535
  )
    throw new Error("Invalid PORT");
  const host = env.HOST ?? defaults.host;
  if (!["127.0.0.1", "::1"].includes(host))
    throw new Error("HOST must be loopback");
  const db = env.DB_PATH ?? "rustbucket.db";
  if (!db || db === ":memory:" || db.includes("\0"))
    throw new Error("Invalid DB_PATH");
  return {
    host,
    port,
    db: resolve(db),
    schema: readFileSync("storage/schema.sql", "utf8"),
  };
}
