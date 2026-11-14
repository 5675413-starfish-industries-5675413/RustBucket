# RustBucket v1 behavioral contract

The normative contract consists of openapi.yaml, this document, errors.md,
error-catalog.json, runtime-defaults.json, and storage/schema.sql. It is not yet a
verified/frozen service baseline. Hashes in hashes.json detect accidental edits.

## HTTP

HTTP/1.1; bind 127.0.0.1 by default. HOST, PORT (including 0 for tests), and DB_PATH
configure launch. A ready process emits one JSON line with `event: "ready"` and
its actual numeric `port`; it must not emit readiness before both DB workers are
ready. No proxy, TLS or CORS functionality. Only exact paths /v1/logs and /health
exist. Wrong methods including HEAD and OPTIONS return 405 with Allow set to
`GET, POST` or `GET`; unknown paths return 404. HEAD has no response body per HTTP.
Query keys on /health are rejected with 400. POST query keys are rejected with 400.
Routing/method checks precede endpoint validation after the global guard.

POST accepts application/json with optional charset=utf-8 (case insensitive media
type/charset, optional whitespace); other parameters or content types return 415.
Any Content-Encoding header, including identity, returns 415. Missing Content-Type
returns 415. Completed framed bodies of 262144 bytes are allowed; one additional
byte returns 413. JSON whitespace counts toward the body and write byte budget.
Streaming overlimit bodies may have the connection closed after 413. Malformed
HTTP framing is outside this JSON contract; the server must terminate safely.

JSON must be valid UTF-8 with no BOM. Reject duplicate decoded object keys at
**every** depth with 400 (including equivalent escaped keys). Reject unpaired
UTF-16 surrogate escapes and invalid raw UTF-8 with 400. Valid surrogate pairs
are accepted unchanged as Unicode scalar values. Do not normalize or trim text.
JSON comparison is structural. Date, Server, Content-Length, Connection, header
case/order and JSON whitespace/key order are excluded. Content-Type of JSON
responses must be application/json (optional UTF-8 charset). Error messages and
codes are exact; no stack traces or echoed input.

## Ingestion

Root must be an object with exactly events, a nonempty array of at most 100.
Failures at that level are invalid_batch. Each event is an object with exactly
id, timestamp, service, level, message; all must be strings, not null. No coercion.
Validate all events before admission or duplicate detection. An invalid event
anywhere causes invalid_event and no storage mutation. ID is 1–128 ASCII bytes,
`[A-Za-z0-9][A-Za-z0-9._:-]*`; case sensitive. Service is `[a-z][a-z0-9_-]{0,63}`.
Level is debug/info/warn/error. Message is 1–2048 UTF-8 bytes, including whitespace
and escaped NUL if present. Unknown event fields are invalid_event.

Timestamp is a valid Gregorian date in years 1970–9999 with UTC uppercase T/Z,
seconds 00–59, and optional 1–3 fractional digits. No leap seconds, offsets,
rollover, rounding, or automatic date normalization. Store integer epoch ms;
render exactly YYYY-MM-DDTHH:mm:ss.SSSZ. Maximum is 253402300799999.

One batch uses one BEGIN IMMEDIATE transaction. Any repeated ID within the batch
or existing storage rolls back every insertion and returns 409. SQLite uniqueness
is final authority during races. 201 {"accepted": N} is generated only after COMMIT.
No merging transactions across requests and no idempotent replay success.

## Query

GET /v1/logs permits service, level, from, to, limit only, each at most once after
percent decoding. Invalid percent encodings or invalid UTF-8 are bad_request.
Service/level/timestamps have ingestion lexical rules. Limit matches [1-9][0-9]*,
is 1–500, defaults to 100; signs, leading zeros, empty/float/NaN are invalid.
from is inclusive and to exclusive; when both exist require from < to.
Combine filters with AND, using bound SQL parameters. Sort timestamp_ms DESC,
id COLLATE BINARY DESC. Return {"events": [...]} preserving stored strings and
canonical timestamps. No pagination or query-by-ID endpoint exists in v1.
An empty match returns an empty array. GET does not write.

## Admission, lifecycle, and ambiguity

The global guard runs before parsing: saturation can produce 429 for any request,
including health. Otherwise precedence is media type/encoding, raw size, JSON
syntax, batch/event/query validation, write/read admission, database commit.
Readiness failure after the global guard returns 503 before endpoint work.
Writes are bounded by outstanding count AND original body bytes; executing work
is included. Reads are independently bounded. Limits are runtime-defaults.json.
Reject immediately; do not wait for permits. 429 guarantees no write occurred.
A disconnect releases the HTTP guard but not an admitted storage operation's
permit; that owner releases exactly once on completion or worker failure.

One writer and one reader connection execute in dedicated blocking contexts.
Health is 200 {"status":"ok"} only after both workers initialize and schema/settings
verify. Worker failure makes readiness fail and deterministically settles pending
work. No silent restart. Startup errors exit nonzero without fallback DB paths.
SIGINT/SIGTERM stop admission, drain accepted work for 10000ms, and close cleanly
(exit 0). Fatal worker/storage failure or grace expiry exits nonzero and reports
ambiguous work without payloads. A racing reachable request receives 503;
connection refusal after listener closure is expected.

Timeout/disconnect after admission can commit without observable 201. Do not
infer absence from transport failure or claim exactly-once delivery. Reconcile
through bounded filters or operator DB inspection; v1 cannot enumerate arbitrary
history by API. Restart/SIGKILL tests establish process-crash recovery only, not
power-loss durability. WAL/FULL depends on filesystem/hardware guarantees.

## Test-only fault protocol

Separate test executable only; production/benchmark builds must omit hooks.
RUSTBUCKET_FAULT selects one barrier: before_admission, after_admission,
during_transaction, after_commit, after_read_admission, before_parse,
writer_failure, reader_failure. Barriers affect /v1/logs only (not health).
A graceful shutdown emits {"event":"draining"} when admission has stopped.
The test executable uses stdin/stdout JSON-line control. It emits
{"event":"barrier","name":NAME,"requestId":ID} only at the actual controlled point.
The harness sends {"action":"release","name":NAME,"requestId":ID} or terminates
the process group after observing that exact barrier. No sleep-based guessing.
Fault suites must fail if required barriers are unavailable, never skip them.
