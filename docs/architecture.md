# TypeScript architecture (implemented, Phase 2)

Fastify's main thread parses/validates and owns three admission budgets. One
better-sqlite3 writer Worker and one separate reader Worker own one connection
each. SQLite never executes on an HTTP handler's event loop. Startup is sequential
(writer initializes/checks schema, then reader opens) and readiness is published
only after both workers report actual settings and native compile options.

`services/typescript/src/app.ts` owns lifecycle and HTTP guards; `admission.ts`
accounts count and original body bytes; `validation.ts` handles strict decoding,
calendar validation, query parsing and parameterized query templates. `pool.ts`
correlates messages and settles pending requests on worker failure. The workers
execute explicit BEGIN IMMEDIATE/COMMIT per batch, roll back constraints, and
return results after commit. Read results convert integer ms to canonical UTC.

Budgets include executing operations. Global HTTP ownership ends when the
response finishes/closes; write/read ownership continues until storage settles,
including disconnected clients. No per-request worker or unbounded producer
backlog is used. Body memory and parsed objects may coexist, but request counts,
raw body bytes and outstanding writer bytes are all bounded. Health performs no
write. Diagnostics contain status/duration/counts and startup settings, never
message bodies, query strings or stack traces.

SIGINT/SIGTERM change admission state immediately and close the listener. Existing
operations drain; workers close; newly idle keep-alive connections are closed
before waiting for network shutdown. Repeated signals are idempotent. Fatal worker
death or the 10-second grace deadline produces nonzero exit. A forced deadline
reports outstanding operations as ambiguous. A kill after commit but before reply
can persist a complete batch without any observed 201.

`tests/service/test-main.ts` and `test-worker.ts` are separate from the production
build. Only that entrypoint reads fault configuration and attaches stdin controls
and SharedArrayBuffer barriers. Production calls `start()` without hook injection;
P01 verifies fault environment does not activate hooks. Benchmark commands must
use services/typescript/dist/main.js, never the test entrypoint.

Shared SQL defines four indexes. WAL/FULL, busy timeout, cache, checkpoint, page
size and schema version are checked on actual connections; reader query_only=ON.
Existing incompatible or non-writable writer DB files are refused. This is a
single-writer SQLite architecture; no throughput or migration advantage is claimed.
