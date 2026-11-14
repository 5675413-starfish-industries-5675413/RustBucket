import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Service } from "../harness/process.js";
import { inspect } from "../harness/inspect.js";
import {
  event,
  batch,
  canonical,
  exactBody,
  type Event,
} from "../fixtures/events.js";
const catalog = JSON.parse(
  readFileSync("spec/error-catalog.json", "utf8"),
) as Record<string, { status: number; message: string }>;
type Reply = Awaited<ReturnType<Service["request"]>>;
function error(reply: Reply, code: string) {
  const e = catalog[code]!;
  assert.equal(reply.status, e.status);
  assert.deepEqual(reply.body, { error: { code, message: e.message } });
  assert.match(
    reply.headers.get("content-type") ?? "",
    /^application\/json(?:;|$)/i,
  );
}
async function withService(fn: (s: Service) => Promise<void>) {
  const s = await Service.start();
  try {
    await fn(s);
  } finally {
    await s.cleanup();
  }
}
const post = (s: Service, events: unknown[]) =>
  s.request("POST", "/v1/logs", batch(events));
async function rows(s: Service) {
  const r = await s.request("GET", "/v1/logs?limit=500");
  assert.equal(r.status, 200);
  return (r.body as { events: Event[] }).events;
}

test("C01 single commit, Unicode, canonical timestamps and independently persisted values", () =>
  withService(async (s) => {
    const e = event("unicode", {
      message: "🦀 café 漢字\u0000",
      timestamp: "2024-02-29T01:02:03.1Z",
    });
    const r = await post(s, [e]);
    assert.equal(r.status, 201);
    assert.deepEqual(r.body, { accepted: 1 });
    assert.deepEqual(await rows(s), [canonical(e)]);
    assert.equal((await s.stop()).code, 0);
    const db = await inspect(s.db);
    assert.equal(db.integrity, "ok");
    assert.equal(db.user_version, 1);
    assert.equal(db.page_size, 4096);
    assert.equal(db.journal_mode, "wal");
    assert.equal(db.indexes.length, 4);
    assert.deepEqual(db.rows, [
      {
        id: e.id,
        timestamp_ms: Date.parse(e.timestamp),
        service: e.service,
        level: e.level,
        message: e.message,
      },
    ]);
  }));
test("C02 maximum batch and distinct concurrent commits", () =>
  withService(async (s) => {
    const events = Array.from({ length: 100 }, (_, i) =>
      event(`max-${i.toString().padStart(3, "0")}`),
    );
    assert.deepEqual((await post(s, events)).body, { accepted: 100 });
    const replies = await Promise.all(
      Array.from({ length: 12 }, (_, i) => post(s, [event(`concurrent-${i}`)])),
    );
    assert.ok(replies.every((r) => r.status === 201));
    assert.equal((await rows(s)).length, 112);
  }));
const invalidBatches: unknown[] = [
  null,
  [],
  {},
  { events: null },
  { events: {} },
  { events: [] },
  { events: [event()], extra: true },
  { events: Array.from({ length: 101 }, (_, i) => event(`too-many-${i}`)) },
];
for (const [i, body] of invalidBatches.entries())
  test(`C03.${i} invalid batch shape is atomic`, () =>
    withService(async (s) => {
      error(
        await s.request("POST", "/v1/logs", JSON.stringify(body)),
        "invalid_batch",
      );
      assert.deepEqual(await rows(s), []);
    }));
const invalidEvents: unknown[] = [
  null,
  [],
  {},
  { ...event(), extra: true },
  ...["id", "timestamp", "service", "level", "message"].flatMap((key) => {
    const e: Record<string, unknown> = { ...event() };
    delete e[key];
    return [
      e,
      { ...event(), [key]: null },
      { ...event(), [key]: 1 },
      { ...event(), [key]: [] },
    ];
  }),
  event(""),
  event("-bad"),
  event("é"),
  event("a".repeat(129)),
  event("e", { service: "" }),
  event("e", { service: "Upper" }),
  event("e", { service: "a".repeat(65) }),
  event("e", { level: "fatal" }),
  event("e", { message: "" }),
  event("e", { message: "🦀".repeat(513) }),
];
for (const [i, value] of invalidEvents.entries())
  test(`C04.${i} invalid event in middle leaves no rows`, () =>
    withService(async (s) => {
      error(
        await post(s, [event("before"), value, event("after")]),
        "invalid_event",
      );
      assert.deepEqual(await rows(s), []);
    }));
test("C05 exact ID/service/UTF-8 byte limits are accepted", () =>
  withService(async (s) => {
    const e = event("a".repeat(128), {
      service: "s".repeat(64),
      message: "🦀".repeat(512),
    });
    assert.equal((await post(s, [e])).status, 201);
    assert.deepEqual(await rows(s), [canonical(e)]);
  }));
test("C06 exact raw body boundary and one byte over", () =>
  withService(async (s) => {
    assert.equal(
      (await s.request("POST", "/v1/logs", exactBody(262144))).status,
      201,
    );
    error(
      await s.request("POST", "/v1/logs", exactBody(262145, "too-big")),
      "payload_too_large",
    );
    assert.equal((await rows(s)).length, 1);
  }));
const invalidDates = [
  "1969-12-31T23:59:59Z",
  "10000-01-01T00:00:00Z",
  "2023-02-29T00:00:00Z",
  "2024-04-31T00:00:00Z",
  "2024-00-01T00:00:00Z",
  "2024-01-00T00:00:00Z",
  "2024-01-01T24:00:00Z",
  "2024-01-01T00:60:00Z",
  "2024-01-01T00:00:60Z",
  "2024-01-01T00:00:00+00:00",
  "2024-01-01T00:00:00-01:00",
  "2024-01-01T00:00:00.1234Z",
  "2024-01-01T00:00:00.Z",
  "2024-01-01t00:00:00z",
  "2024-1-1T00:00:00Z",
  "2024-01-01",
];
for (const [i, timestamp] of invalidDates.entries())
  test(`C07.${i} rejects malformed calendar timestamp`, () =>
    withService(async (s) => {
      error(await post(s, [event("date", { timestamp })]), "invalid_event");
    }));
test("C08 date range endpoints and fractional normalization", () =>
  withService(async (s) => {
    const dates = [
      "1970-01-01T00:00:00Z",
      "2000-02-29T00:00:00.01Z",
      "2024-02-29T00:00:00.123Z",
      "9999-12-31T23:59:59.999Z",
    ];
    const es = dates.map((timestamp, i) => event(`date-${i}`, { timestamp }));
    assert.equal((await post(s, es)).status, 201);
    assert.deepEqual(await rows(s), es.map(canonical).reverse());
  }));
test("C09 duplicate inside batch and failed unique constraint after earlier insert roll back", () =>
  withService(async (s) => {
    error(await post(s, [event("x"), event("x")]), "duplicate_event_id");
    assert.deepEqual(await rows(s), []);
    assert.equal((await post(s, [event("old")])).status, 201);
    error(
      await post(s, [event("new-before"), event("old"), event("new-after")]),
      "duplicate_event_id",
    );
    assert.equal((await s.stop()).code, 0);
    assert.deepEqual(
      (await inspect(s.db)).rows.map((r) => r.id),
      ["old"],
    );
  }));
test("C10 concurrent duplicate race has exactly one committed winner", () =>
  withService(async (s) => {
    const replies = await Promise.all(
      Array.from({ length: 10 }, () => post(s, [event("race")])),
    );
    assert.equal(replies.filter((r) => r.status === 201).length, 1);
    for (const r of replies.filter((r) => r.status !== 201))
      error(r, "duplicate_event_id");
    assert.equal((await rows(s)).length, 1);
  }));
test("C11 filters, inclusive/exclusive time and binary tie order", () =>
  withService(async (s) => {
    const es = [
      event("A"),
      event("a"),
      event("z", { service: "api" }),
      event("old", { timestamp: "2026-11-13T11:59:59Z", level: "error" }),
      event("new", { timestamp: "2026-11-13T12:00:01Z", level: "warn" }),
    ];
    assert.equal((await post(s, es)).status, 201);
    const cases: [string, string[]][] = [
      ["", ["new", "z", "a", "A", "old"]],
      ["?service=checkout", ["new", "a", "A", "old"]],
      ["?level=error", ["old"]],
      [
        "?from=2026-11-13T12%3A00%3A00Z&to=2026-11-13T12%3A00%3A01Z",
        ["z", "a", "A"],
      ],
      [
        "?service=checkout&level=info&from=2026-11-13T12%3A00%3A00Z&to=2026-11-13T12%3A00%3A01Z&limit=1",
        ["a"],
      ],
      ["?service=missing", []],
    ];
    for (const [query, ids] of cases) {
      const r = await s.request("GET", "/v1/logs" + query);
      assert.equal(r.status, 200);
      assert.deepEqual(
        (r.body as { events: Event[] }).events.map((e) => e.id),
        ids,
      );
    }
  }));
test("C12 default and maximum query limit", () =>
  withService(async (s) => {
    for (let n = 0; n < 6; n++)
      assert.equal(
        (
          await post(
            s,
            Array.from({ length: 100 }, (_, i) =>
              event(`limit-${String(n * 100 + i).padStart(3, "0")}`),
            ),
          )
        ).status,
        201,
      );
    assert.equal(
      ((await s.request("GET", "/v1/logs")).body as { events: Event[] }).events
        .length,
      100,
    );
    assert.equal((await rows(s)).length, 500);
  }));
const invalidQueries = [
  "wat=1",
  "service=a&service=b",
  "serv%69ce=a&service=b",
  "service=",
  "service=UPPER",
  "level=fatal",
  "limit=",
  "limit=0",
  "limit=501",
  "limit=-1",
  "limit=+1",
  "limit=01",
  "limit=1.0",
  "limit=NaN",
  "limit=2?unexpected",
  "limit=1e2",
  "limit=999999999999999999999999",
  "from=2024-01-01",
  "from=2024-01-01T00:00:00Z&to=2024-01-01T00:00:00Z",
  "from=2025-01-01T00:00:00Z&to=2024-01-01T00:00:00Z",
  "service=%ZZ",
  "service=%FF",
];
for (const [i, query] of invalidQueries.entries())
  test(`C13.${i} invalid query rejected`, () =>
    withService(async (s) => {
      error(await s.request("GET", "/v1/logs?" + query), "bad_request");
    }));
const invalidJson = [
  "{",
  "",
  "null null",
  '{"events":[],"events":[]}',
  '{"events":[],"\\u0065vents":[]}',
  batch([event()]).replace('"id":"evt-001"', '"id":"evt-001","id":"x"'),
  '{"events":[],"extra":{"x":1,"x":2}}',
  batch([event()]).replace("Synthetic test event", "\\ud800"),
  batch([event()]).replace("Synthetic test event", "\\udc00"),
  "\ufeff" + batch([event()]),
];
for (const [i, body] of invalidJson.entries())
  test(`C14.${i} malformed JSON, decoded duplicate keys or Unicode`, () =>
    withService(async (s) => {
      error(await s.request("POST", "/v1/logs", body), "bad_request");
    }));
test("C15 raw malformed UTF-8 rejected; escaped surrogate pair accepted", () =>
  withService(async (s) => {
    const b = Buffer.concat([
      Buffer.from(
        '{"events":[{"id":"x","timestamp":"2024-01-01T00:00:00Z","service":"s","level":"info","message":"',
      ),
      Buffer.from([0xc3, 0x28]),
      Buffer.from('"}]}'),
    ]);
    error(await s.request("POST", "/v1/logs", b), "bad_request");
    assert.equal(
      (
        await s.request(
          "POST",
          "/v1/logs",
          batch([event()]).replace("Synthetic test event", "\\ud83e\\udd80"),
        )
      ).status,
      201,
    );
  }));
test("C16 media precedence, unsupported encodings, unknown routes and methods", () =>
  withService(async (s) => {
    for (const headers of [
      {},
      { "content-type": "text/plain" },
      { "content-type": "application/json;charset=latin1" },
      { "content-type": "application/json;foo=bar" },
      { "content-type": "application/json", "content-encoding": "gzip" },
      { "content-type": "application/json", "content-encoding": "identity" },
    ])
      error(
        await s.request("POST", "/v1/logs", "{", headers),
        "unsupported_media_type",
      );
    error(
      await s.request("POST", "/v1/logs", "x".repeat(262145), {
        "content-type": "text/plain",
      }),
      "unsupported_media_type",
    );
    error(await s.request("GET", "/missing"), "not_found");
    for (const method of ["PUT", "DELETE", "OPTIONS"]) {
      const r = await s.request(method, "/v1/logs");
      error(r, "method_not_allowed");
      assert.equal(r.headers.get("allow"), "GET, POST");
    }
    const head = await s.request("HEAD", "/health");
    assert.equal(head.status, 405);
    assert.equal(head.body, null);
    assert.equal(head.headers.get("allow"), "GET");
    error(await s.request("GET", "/health?x=1"), "bad_request");
    error(
      await s.request("POST", "/v1/logs?x=1", batch([event()])),
      "bad_request",
    );
    assert.equal(
      (
        await s.request("POST", "/v1/logs", batch([event()]), {
          "content-type": "Application/JSON; Charset=UTF-8",
        })
      ).status,
      201,
    );
  }));
test("C17 simultaneous reads and writes retain deterministic ordering", () =>
  withService(async (s) => {
    const es = Array.from({ length: 20 }, (_, i) =>
      event(`stress-${String(i).padStart(3, "0")}`),
    );
    const replies = await Promise.all(
      es.flatMap((e) => [post(s, [e]), s.request("GET", "/v1/logs")]),
    );
    assert.ok(replies.every((r) => [200, 201].includes(r.status)));
    for (const r of replies.filter((r) => r.status === 200)) {
      const ids = (r.body as { events: Event[] }).events.map((e) => e.id);
      assert.deepEqual(ids, [...ids].sort().reverse());
    }
    assert.deepEqual(await rows(s), es.map(canonical).reverse());
  }));
test("C18 clean restart uses exact same database and retains commit", () =>
  withService(async (s) => {
    const e = event("restart");
    assert.equal((await post(s, [e])).status, 201);
    assert.equal((await s.stop()).code, 0);
    assert.equal((await inspect(s.db)).rows.length, 1);
    const again = await Service.start(undefined, { db: s.db });
    try {
      assert.deepEqual(await rows(again), [canonical(e)]);
      error(await post(again, [e]), "duplicate_event_id");
      assert.equal((await again.stop()).code, 0);
    } finally {
      await again.cleanup();
    }
    assert.equal((await inspect(s.db)).integrity, "ok");
  }));
