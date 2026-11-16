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

## Rust equivalent (verified candidate, Phase 4)

`services/rust/src/main.rs` owns Axum handlers and shutdown coordination;
`admission.rs` provides count/byte permits released by ownership drop;
`lifecycle.rs` keeps fatal failure distinct from ordinary drain. The global
permit lives with the response body or handler until completion/disconnect.
A capped Tokio task transfers each accepted storage permit to a bounded worker
job, so dropping the HTTP future cannot cancel or prematurely release an
admitted transaction. Exactly one writer and one reader thread own their
connections; blocking SQL never runs on the async HTTP thread.

`json.rs` validates syntax and duplicate decoded keys using an iterative flat
arena, avoiding recursive parse/drop overflow on deeply nested input.
`validation.rs` enforces the same Gregorian/Unicode/byte/query rules. `storage.rs`
verifies the common schema/settings before readiness, uses prepared inserts and
BEGIN IMMEDIATE/COMMIT, and maps constraint failures to atomic rollback.

Network shutdown and storage draining are polled concurrently. This matters:
the first Rust full-suite run found that suspending the server future during
drain left the listener bound but unserviced. The implementation was corrected;
the original F09 assertion then passed. No shared test was relaxed.

Rust's fault controller exists only behind `fault-injection`, built under
`target/test-hooks`. The production release is built without that feature.
The async HTTP runtime is current-thread; two blocking SQLite threads are always
separate. Temporary blocking join tasks are used only during shutdown. Runtime
threading, JSON and SQLite compile-option differences remain explicit parts of
the complete-stack experiment. Both implementations log request outcome/counts
without payloads; internal diagnostic duration points differ slightly, so
benchmark latency is always measured externally by the common generator.
