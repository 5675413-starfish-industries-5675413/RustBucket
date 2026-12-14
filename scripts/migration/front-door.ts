import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { once } from "node:events";
import type { HttpConfig } from "./http-config.js";
import type { HttpServer } from "./http-process.js";

type Lease = {
  server: HttpServer;
  owner: string;
  fallback: boolean;
  release: () => void;
};
const routing = "x-rustbucket-";
function headers(raw: string[]) {
  const skip = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
  ]);
  for (let i = 0; i < raw.length; i += 2)
    if (raw[i]!.toLowerCase() === "connection")
      for (const name of raw[i + 1]!.toLowerCase().split(","))
        skip.add(name.trim());
  const result: Record<string, string[]> = Object.create(null);
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i]!.toLowerCase();
    if (!skip.has(name) && !name.startsWith(routing))
      (result[name] ??= []).push(raw[i + 1]!);
  }
  return result;
}
function error(res: ServerResponse, status: number, code: string) {
  if (res.destroyed) return;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, {
    "content-type": "application/json",
    connection: "close",
  });
  res.end(JSON.stringify({ error: code }));
}
export async function listen(
  config: HttpConfig,
  acquire: () => Lease | undefined,
  log: (event: string, details: Record<string, unknown>) => void,
) {
  let sequence = 0;
  async function forward(req: IncomingMessage, res: ServerResponse) {
    const id = ++sequence;
    const path = req.url ?? "";
    if (!/^\/(?!\/)/.test(path) || req.headers.upgrade || req.headers.trailer)
      return error(res, 400, "unsupported_request");
    const h = headers(req.rawHeaders);
    if (Object.values(h).some((v) => v.length !== 1))
      return error(res, 400, "duplicate_header");
    const lease = acquire();
    if (!lease) return error(res, 503, "not_admitted");
    const { server, owner, fallback } = lease;
    res.setHeader(routing + "owner", owner);
    res.setHeader(routing + "fallback", String(fallback));
    const timer = setTimeout(() => req.destroy(), config.timeoutMs);
    let sent = false;
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > config.maxBytes) return error(res, 413, "body_limit");
        chunks.push(chunk);
      }
      clearTimeout(timer);
      if (!req.complete || res.destroyed) return;
      const fields = Object.fromEntries(
        Object.entries(h).map(([k, v]) => [k, v[0]!]),
      );
      fields["content-length"] = String(bytes);
      server.assertLive();
      log("dispatch", { id, owner, fallback });
      sent = true;
      const raw = await server.send({
        method: req.method!,
        path,
        headers: fields,
        bodyBase64: Buffer.concat(chunks).toString("base64"),
        expect: config.readiness.probe.expect,
      });
      const response = headers(raw.headers);
      for (const [name, values] of Object.entries(response))
        res.setHeader(name, values);
      res.writeHead(raw.status);
      res.end(Buffer.from(raw.bodyBase64, "base64"));
      log("response", { id, owner, fallback, status: raw.status });
    } catch {
      log(sent ? "ambiguous" : "rejected", { id, owner, fallback });
      error(res, sent ? 502 : 503, sent ? "outcome_unknown" : "not_dispatched");
    } finally {
      clearTimeout(timer);
      lease.release();
    }
  }
  const http = createServer(
    {
      maxHeaderSize: 16384,
      requestTimeout: config.timeoutMs,
      headersTimeout: config.timeoutMs,
    },
    (req, res) => {
      void forward(req, res).catch(() => error(res, 503, "unavailable"));
    },
  );
  http.maxConnections = 32;
  http.maxRequestsPerSocket = 1;
  http.setTimeout(config.timeoutMs * 2);
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  const address = http.address();
  if (!address || typeof address === "string")
    throw new Error("Missing loopback address");
  return {
    port: address.port,
    close: () => {
      http.close();
    },
  };
}
