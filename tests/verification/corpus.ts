/** Independent, deterministic construction of requests and contract expectations. */
import { readFileSync } from "node:fs";
import { hash } from "./evidence.js";
export interface Row {
  id: string;
  timestamp_ms: number;
  service: string;
  level: string;
  message: string;
}
export interface Event {
  id: string;
  timestamp: string;
  service: string;
  level: string;
  message: string;
}
export interface Reply {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}
export type Step =
  | {
      id: string;
      kind: "request";
      family: string;
      method: string;
      path: string;
      bodyBase64?: string;
      headers: Record<string, string>;
      expected: Reply;
    }
  | {
      id: string;
      kind: "checkpoint";
      family: "persistence-restart";
      rows: Row[];
    };
export interface Corpus {
  schema: "rustbucket/differential-corpus-v1";
  seeds: number[];
  rounds: number;
  steps: Step[];
}
export const requiredFamilies = [
  "health",
  "valid-write",
  "utf8-boundary",
  "byte-limit",
  "batch-limit",
  "duplicate-id",
  "atomic-rollback",
  "duplicate-key",
  "invalid-utf8",
  "invalid-unicode",
  "timestamp",
  "shape",
  "query",
  "query-invalid",
  "media",
  "body-limit",
  "routing",
  "persistence-restart",
];
const errors = JSON.parse(
  readFileSync("spec/error-catalog.json", "utf8"),
) as Record<string, { status: number; message: string }>;
export function expectedError(code: string): Reply {
  const e = errors[code];
  if (!e) throw new Error(`Unknown contract error ${code}`);
  return {
    status: e.status,
    body: { error: { code, message: e.message } },
    headers: { "content-type": "json" },
  };
}
export const ordered = (rows: Row[]) =>
  [...rows].sort(
    (a, b) =>
      b.timestamp_ms - a.timestamp_ms ||
      (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );
const asEvent = ({ timestamp_ms, ...row }: Row): Event => ({
  ...row,
  timestamp: new Date(timestamp_ms).toISOString(),
});
export function validateCorpus(corpus: Corpus) {
  if (
    corpus.schema !== "rustbucket/differential-corpus-v1" ||
    !Array.isArray(corpus.steps) ||
    !corpus.steps.length ||
    corpus.steps.length > 5000
  )
    throw new Error("Empty or unsupported corpus");
  if (new Set(corpus.steps.map((s) => s.id)).size !== corpus.steps.length)
    throw new Error("Duplicate case ID");
  for (const family of requiredFamilies)
    if (!corpus.steps.some((s) => s.family === family))
      throw new Error(`Missing required family: ${family}`);
  if (corpus.steps.at(-1)?.kind !== "checkpoint")
    throw new Error("Final persistence checkpoint required");
  for (const step of corpus.steps) {
    if (
      !/^case-[0-9]{5}$/.test(step.id) ||
      !requiredFamilies.includes(step.family)
    )
      throw new Error("Invalid case identity/family");
    if (step.kind !== "request" && step.kind !== "checkpoint")
      throw new Error("Unsupported step");
    if (
      step.kind === "checkpoint" &&
      (!Array.isArray(step.rows) || step.rows.length > 1000)
    )
      throw new Error("Invalid checkpoint");
    if (
      step.kind === "request" &&
      (!/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)$/.test(step.method) ||
        !step.path.startsWith("/") ||
        /[\r\n]/.test(step.path) ||
        !step.expected ||
        !Number.isInteger(step.expected.status))
    )
      throw new Error("Invalid request definition");
    if (
      step.kind === "request" &&
      step.bodyBase64 !== undefined &&
      Buffer.from(step.bodyBase64, "base64").toString("base64") !==
        step.bodyBase64
    )
      throw new Error("Non-canonical request bytes");
  }
}
export function corpusHash(corpus: Corpus) {
  return hash(JSON.stringify(corpus));
}
export function generate(seeds = [1, 7, 42], rounds = 2): Corpus {
  if (
    !seeds.length ||
    seeds.length > 8 ||
    new Set(seeds).size !== seeds.length ||
    seeds.some((s) => !Number.isInteger(s) || s < 0 || s > 0xffffffff)
  )
    throw new Error("Use 1–8 distinct uint32 seeds");
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 8)
    throw new Error("Rounds must be 1–8");
  const steps: Step[] = [];
  const state = new Map<string, Row>();
  const next = () => `case-${String(steps.length + 1).padStart(5, "0")}`;
  const send = (
    family: string,
    method: string,
    path: string,
    expected: Reply,
    bytes?: string | Buffer,
    headers?: Record<string, string>,
  ) => {
    steps.push({
      id: next(),
      kind: "request",
      family,
      method,
      path,
      headers:
        headers ??
        (bytes === undefined ? {} : { "content-type": "application/json" }),
      ...(bytes === undefined
        ? {}
        : { bodyBase64: Buffer.from(bytes).toString("base64") }),
      expected,
    });
  };
  const read = (
    path = "/v1/logs?limit=500",
    rows = ordered([...state.values()]).slice(0, 500),
  ) =>
    send("query", "GET", path, {
      status: 200,
      body: { events: rows.map(asEvent) },
      headers: { "content-type": "json" },
    });
  const checkpoint = () =>
    steps.push({
      id: next(),
      kind: "checkpoint",
      family: "persistence-restart",
      rows: ordered([...state.values()]),
    });
  const put = (rows: Row[], family = "valid-write", body?: string) => {
    send(
      family,
      "POST",
      "/v1/logs",
      {
        status: 201,
        body: { accepted: rows.length },
        headers: { "content-type": "json" },
      },
      body ?? JSON.stringify({ events: rows.map(asEvent) }),
    );
    for (const row of rows) {
      if (state.has(row.id))
        throw new Error("Generator repeated a successful ID");
      state.set(row.id, row);
    }
  };
  const bad = (family: string, code: string, body: string | Buffer) =>
    send(family, "POST", "/v1/logs", expectedError(code), body);
  send("health", "GET", "/health", {
    status: 200,
    body: { status: "ok" },
    headers: { "content-type": "json" },
  });
  for (const seed of seeds) {
    let value = seed;
    const pick = (n: number) => {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value % n;
    };
    for (let round = 0; round < rounds; round++) {
      const prefix = `s${seed}-r${round}`;
      const make = (suffix: string, message = "synthetic"): Row => ({
        id: `${prefix}-${suffix}`,
        timestamp_ms: 1709164800000 + pick(10) * 1000 + pick(1000),
        service: ["alpha", "beta", "a" + "z".repeat(63)][pick(3)]!,
        level: ["debug", "info", "warn", "error"][pick(4)]!,
        message,
      });
      const a = make(
        "A",
        ["🦀 café 漢字\u0000", "x", " ", "e\u0301", "\n\t"][pick(5)]!,
      );
      const b = { ...make("z"), timestamp_ms: a.timestamp_ms };
      put([a, b]);
      read();
      const boundary = make("max-message", "🦀".repeat(512));
      put([boundary], "utf8-boundary");
      bad(
        "byte-limit",
        "invalid_event",
        JSON.stringify({
          events: [
            { ...asEvent(make("too-long")), message: "🦀".repeat(512) + "x" },
          ],
        }),
      );
      bad(
        "duplicate-id",
        "duplicate_event_id",
        JSON.stringify({ events: [asEvent(a)] }),
      );
      const fresh = make("must-not-persist");
      bad(
        "atomic-rollback",
        "duplicate_event_id",
        JSON.stringify({ events: [asEvent(fresh), asEvent(a)] }),
      );
      const duplicate = make("same-batch");
      bad(
        "duplicate-id",
        "duplicate_event_id",
        JSON.stringify({ events: [asEvent(duplicate), asEvent(duplicate)] }),
      );
      checkpoint();
      read();
      const event = asEvent(make("invalid"));
      const raw = JSON.stringify(event);
      bad(
        "duplicate-key",
        "bad_request",
        `{"events":[${raw}],"\\u0065vents":[${raw}]}`,
      );
      bad(
        "duplicate-key",
        "bad_request",
        `{"events":[${raw.slice(0, -1)},"\\u006dessage":"second"}]}`,
      );
      bad(
        "invalid-unicode",
        "bad_request",
        `{"events":[${raw.replace('"synthetic"', '"\\ud800"')}]}`,
      );
      bad(
        "invalid-utf8",
        "bad_request",
        Buffer.concat([
          Buffer.from('{"events":[{"message":"'),
          Buffer.from([0xc3, 0x28]),
          Buffer.from('"}]}'),
        ]),
      );
      for (const timestamp of [
        "2023-02-29T00:00:00Z",
        "2024-02-29T00:00:60Z",
        "1970-01-01T00:00:00.0000Z",
        "2024-01-01T00:00:00+00:00",
      ])
        bad(
          "timestamp",
          "invalid_event",
          JSON.stringify({ events: [{ ...event, timestamp }] }),
        );
      bad(
        "shape",
        "invalid_event",
        JSON.stringify({
          events: [
            asEvent(make("before-invalid")),
            { ...event, unknown: true },
          ],
        }),
      );
      bad("shape", "invalid_batch", '{"events":[],"extra":true}');
      bad("shape", "invalid_batch", '{"events":[]}');
      const filtered = ordered(
        [...state.values()].filter(
          (r) => r.service === a.service && r.level === a.level,
        ),
      ).slice(0, 500);
      read(
        `/v1/logs?service=${a.service}&level=${a.level}&limit=500`,
        filtered,
      );
      const from = a.timestamp_ms,
        to = from + 1;
      read(
        `/v1/logs?from=${encodeURIComponent(new Date(from).toISOString())}&to=${encodeURIComponent(new Date(to).toISOString())}&limit=500`,
        ordered(
          [...state.values()].filter(
            (r) => r.timestamp_ms >= from && r.timestamp_ms < to,
          ),
        ).slice(0, 500),
      );
      for (const query of [
        "limit=0",
        "limit=01",
        "limit=501",
        "limit=1&%6cimit=2",
        "unknown=x",
        "service=%FF",
        "from=2024-01-01T00:00:00Z&to=2024-01-01T00:00:00Z",
      ])
        send(
          "query-invalid",
          "GET",
          "/v1/logs?" + query,
          expectedError("bad_request"),
        );
      send(
        "media",
        "POST",
        "/v1/logs",
        expectedError("unsupported_media_type"),
        "{",
        { "content-type": "text/plain" },
      );
      send("routing", "GET", "/no-such-route", expectedError("not_found"));
      const method = expectedError("method_not_allowed");
      method.headers.allow = "GET, POST";
      send("routing", "DELETE", "/v1/logs", method);
      checkpoint();
    }
  }
  const row: Row = {
    id: "body-boundary",
    timestamp_ms: 0,
    service: "limits",
    level: "info",
    message: "x",
  };
  const body = JSON.stringify({ events: [asEvent(row)] });
  const exact = body + " ".repeat(262144 - Buffer.byteLength(body));
  put([row], "body-limit", exact);
  bad("body-limit", "payload_too_large", exact + " ");
  const maximum = Array.from({ length: 100 }, (_, i): Row => ({
    ...row,
    id: `batch-${String(i).padStart(3, "0")}`,
    timestamp_ms: 253402300799999,
  }));
  put(maximum, "batch-limit");
  bad(
    "batch-limit",
    "invalid_batch",
    JSON.stringify({
      events: [...maximum, { ...row, id: "over-batch" }].map(asEvent),
    }),
  );
  read();
  checkpoint();
  read();
  checkpoint();
  const corpus: Corpus = {
    schema: "rustbucket/differential-corpus-v1",
    seeds: [...seeds],
    rounds,
    steps,
  };
  validateCorpus(corpus);
  return corpus;
}
