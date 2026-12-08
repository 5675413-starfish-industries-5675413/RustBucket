# RustBucket — Codex Master Implementation Plan

> **Status:** implementation specification, not evidence of completed work.
> **Mission:** build a working TypeScript log-ingestion service, freeze and measure its behavior, independently replace it with Rust, and produce a reproducible evidence-based comparison.
> **Tagline:** One API. Two implementations. Measurable tradeoffs.

## 0. How Codex must operate

You are the lead implementation engineer for **RustBucket**. Treat this document as the controlling project plan and write the code, tests, runners, reports, and documentation needed to complete it. Your job is to deliver an independently reproducible engineering experiment, not a prototype that merely looks complete.

1. **Inspect before editing.** Print repository root, branch, `git status --short`, existing files, installed Node/Rust/Python/k6/SQLite toolchains, platform, and versions. Preserve pre-existing user work. If the repository is empty, bootstrap it. If it contains code, map its current implementation before altering anything.
2. **Create a short execution tracker** at `docs/progress.md` with phase, completed acceptance criteria, evidence, blockers, and next concrete task. Update it after every phase. Keep it a compact truth source, not a stream of generated daily journals.
3. **Do the work in verified increments.** Never announce a phase complete without running its required commands and recording actual results. Build an end-to-end vertical slice before adding broad features. Each independent step should leave the repository buildable.
4. **Use the acceptance gates below.** The baseline must be correct, tagged, and independently benchmarked before the Rust replacement is implemented. The Rust port must pass the exact same externally run suite before A-versus-B benchmark claims.
5. **No invented metrics, tests, citations, commits, or versions.** Missing tools, network access, incompatible native modules, missing permissions, or unavailable benchmark environments must be reported as blockers. Never substitute guessed benchmark results or a simulated benchmark.
6. **Do not quietly change the experiment.** Any decision that changes the external API, durability, database schema, transaction boundaries, queue limits, payload distribution, or benchmark fairness requires an update to the authoritative contract and an explicit documented rationale. After freeze, version any such amendment, rerun both sides, and label old measurements non-comparable.
7. **Do not optimize for a preselected winner.** Implement a competent TypeScript baseline and a comparable Rust replacement. Keep additional Rust optimizations behind a separate phase and configuration/commit.
8. **Prefer simple, readable solutions.** Do not add Kubernetes, Docker Compose dependencies, authentication, cloud infrastructure, distributed queues, external databases, dashboards, GraphQL, Prometheus, full-text indexing, ORM abstractions, or multi-service orchestration to the core MVP.
9. **Security:** bind to loopback by default; do not log ingested message bodies; never commit secrets, real customer logs, raw credentials, or personal data. Use parameterized SQL, input constraints, safe body limits, and explicit resource controls. This service is not internet-production-ready without auth, TLS, rate limiting, and further hardening.
10. **Git discipline:** meaningful local commits/checkpoints when appropriate, no destructive reset, no force push, no rewriting other people's history. Do not push or deploy without explicit authorization. A Git tag must point to the actually verified baseline commit; if tagging cannot be done, report the exact command and reason.
11. **When a tool is absent**, install only under normal local permission rules or document a small, exact prerequisite. Do not claim CI, fault tests, security checks, or benchmarks passed unless they did.
12. **At each phase end**, report changed files, exact commands/results, remaining risks, and the next phase's gate. Continue autonomously through subsequent phases only after the gate is demonstrably green; stop on a genuine blocker rather than hiding it.

**Definition of success:** a third party can check out the repo, build each service, run the identical contract tests, exercise cross-implementation database compatibility, reproduce benchmark workloads with known settings, and regenerate truthful charts/report text from collected measurements. The result may favor either service or neither.

---

## 1. Product scope and explicit exclusions

RustBucket receives structured log events from clients, persists them transactionally to SQLite, and retrieves the newest matching events by service, severity, and time. Three endpoints only:

- `POST /v1/logs` — receive and commit an atomic batch;
- `GET /v1/logs` — retrieve filtered, ordered, bounded results;
- `GET /health` — report readiness of the running process.

**In scope:** HTTP JSON API, strict validation, SQLite, a dedicated writer and bounded admission queue, bounded read execution, clean shutdown, durable commit/restart behavior, shared external tests, fault testing, benchmark fixtures, A/B/C analysis, documentation and CI.

**Out of scope for v1:** browser dashboard, users and authentication, log shipping agents, full-text search, distributed ingestion, pagination across long histories, long-term retention, alerting, cloud deployment, message buses, observability SaaS, multi-tenancy, partitioning, compression, and a general-purpose query language.

A useful service and migration experiment take precedence over features. Keep deferred ideas in a **single** short `docs/future-work.md` only if genuinely needed.

## 2. Technology choices and reproducibility

| Concern | TypeScript | Rust | Shared / tooling |
|---|---|---|---|
| Runtime | **Node 26.x LTS** (exact patch pinned) | stable Rust toolchain (exact channel/version pinned) | Linux x86_64 primary comparison host, macOS supported for development |
| HTTP | Fastify | Axum + Tokio | identical HTTP/JSON behavior |
| SQLite | `better-sqlite3` in dedicated workers | `rusqlite` in dedicated threads | same physical schema, settings, transactions |
| Serialization | JSON facilities, strict validation | Serde JSON, explicit validation | versioned OpenAPI + behavioral specification |
| Tests | Vitest/Node black-box HTTP harness (independent of implementation) | Rust unit/integration tests in addition | common externally run contract suite |
| Load | n/a | n/a | **k6** fixed arrival rate, seeded fixtures |
| Orchestration | n/a | n/a | portable scripts/Makefile; Python 3 for analysis and RSS collector |
| CI | npm locked install | cargo locked build/test | GitHub Actions Linux jobs for correctness, not benchmark conclusions |

Codex must verify current compatibility and choose exact dependency versions at setup time; lock them. Commit `package-lock.json`, `Cargo.lock`, Rust toolchain file, and a pinned Node version file. Do not use unbounded `latest` dependency ranges. Record `node -v`, `npm -v`, `rustc --version --verbose`, `cargo --version`, `k6 version`, `python3 --version`, actual SQLite library versions and compile options for each binding. A difference in SQLite native library version or build flags is a disclosed confounder; align them when practical without sacrificing a secure supported build.

**Native SQLite caution:** `better-sqlite3` and `rusqlite` can link or bundle different SQLite versions. Do not assert they are identical merely because both use SQLite. Introspect `sqlite_version()` and `PRAGMA compile_options` inside each executable. Report mismatches; do not casually swap libraries after baseline freeze.

**Comparative claims:** A/B measures two complete software stacks, *not* pure language speed. Distinguish hardware/OS-specific observations from general claims.

---

## 3. Repository layout to create

```text
rustbucket/
├── AGENTS.md                          # concise, durable agent rules derived from this plan
├── README.md                          # concise explanation and reproduction commands
├── LICENSE
├── .editorconfig
├── .gitignore
├── .node-version
├── rust-toolchain.toml
├── Cargo.toml                          # workspace if useful
├── Cargo.lock
├── package.json                        # npm workspace for TypeScript and shared tests
├── package-lock.json
├── Makefile                            # discoverable verified entrypoints
├── .github/workflows/ci.yml
├── services/
│   ├── typescript/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── main.ts
│   │       ├── app.ts
│   │       ├── config.ts
│   │       ├── validation.ts
│   │       ├── routes/
│   │       ├── queues/
│   │       ├── workers/writer.ts
│   │       ├── workers/reader.ts
│   │       └── storage/
│   └── rust/
│       ├── Cargo.toml
│       └── src/
│           ├── main.rs
│           ├── config.rs
│           ├── api.rs
│           ├── validation.rs
│           ├── admission.rs
│           ├── writer.rs
│           ├── reader.rs
│           └── storage.rs
├── spec/
│   ├── openapi.yaml
│   ├── behavior.md
│   ├── errors.md
│   ├── runtime-defaults.json
│   ├── compatibility-matrix.md
│   └── fixtures/
├── storage/
│   ├── schema.sql
│   └── sqlite-settings.md
├── tests/
│   ├── contract/
│   ├── recovery/
│   ├── interoperability/
│   ├── harness/
│   └── fixtures/
├── bench/
│   ├── k6/
│   ├── workloads/
│   ├── datasets/
│   ├── runner/
│   ├── report/
│   └── README.md
├── results/
│   └── README.md                       # provenance/manifest; generated bulk runs ignored
├── docs/
│   ├── architecture.md
│   ├── migration.md
│   ├── methodology.md
│   ├── decisions.md
│   ├── ai-workflow.md
│   ├── progress.md
│   ├── limitations.md
│   └── final-report.md
└── scripts/
    ├── check-env.*
    ├── run-service.*
    ├── verify.*
    └── demo.*
```

This is a logical structure, not a requirement to create empty placeholder files. Add only files with meaningful content. Keep scripts portable where feasible and document platform dependencies. Use consistent shell exit codes. Do not introduce three competing package managers or redundant scripts.

### Required developer commands

Provide stable root commands (Makefile targets, each clearly documented) equivalent to:

```sh
make doctor                 # print prerequisites and chosen versions
make build-ts               # compile production TS and worker entrypoints
make build-rust             # release build for benchmark; debug build for tests as needed
make run-ts                 # start on configured loopback port
make run-rust               # start on configured loopback port
make test-ts                # run unit + shared black-box suite against TS
make test-rust              # run unit + shared black-box suite against Rust
make test-contract          # both implementations isolated, sequentially
make test-recovery          # deterministic crash/shutdown tests
make test-interop           # TS -> Rust -> TS on a single DB path, sequential processes
make verify                 # format, lint, build, test, schema checks
make bench-smoke            # small non-publishable toolchain validation
make bench-ab              # controlled full A/B run (requires suitable environment)
make report                 # regenerate plots/tables from existing raw results
```

If real command names must differ, keep one discoverable interface and show the actual commands in README. Never have a target silently succeed when a required tool/test is skipped.

---

## 4. Frozen v1 API contract: precise choices

This section resolves ambiguities in the original concept. Codex must convert these choices into `spec/openapi.yaml`, `spec/behavior.md`, `spec/errors.md`, fixtures, and shared tests **before building either service**.

### 4.1 HTTP and response format

- HTTP/1.1 on loopback by default (`127.0.0.1`); configurable `PORT` with port `0` allowed in tests. No proxy or TLS inside MVP.
- JSON request and response with UTF-8. Require `Content-Type: application/json` for POST; optionally accept `application/json; charset=utf-8`. Reject others with `415`.
- Disable request-body compression support or explicitly reject encoded bodies in the same way for both backends; enforce payload limit on actual inbound bytes before full JSON allocation where possible.
- Unknown JSON object properties rejected, not silently stripped. Required fields required. Null is not missing. Arrays where objects expected rejected. No coercion from strings to numbers. Reject duplicate JSON object keys at every nesting depth; use duplicate-aware decoding instead of relying on JSON.parse/serde_json default last-key-wins behavior.
- All error bodies are `{"error":{"code":"...","message":"..."}}`, with exact status mapping and stable error code; not raw framework exceptions. No stack traces to HTTP clients.
- Canonical JSON **structural equivalence** is required, not identical object-key ordering or whitespace. Declare whether headers like `Date`, connection policy, and request IDs are excluded from comparison. Do not require byte-identical JSON.
- Unknown routes: `404`; wrong method on a known route: define `405` behavior and test both implementations. Decide preflight/OPTIONS behavior explicitly (prefer reject; no CORS functionality).

### 4.2 `POST /v1/logs`

Example:

```json
{
  "events": [
    {
      "id": "evt-001",
      "timestamp": "2026-11-13T12:00:00Z",
      "service": "checkout",
      "level": "error",
      "message": "Payment request timed out"
    }
  ]
}
```

Strict initial validation:

| Property | Proposed frozen v1 rule |
|---|---|
| Top-level | object with exactly `events` |
| `events` | array containing **1 to 100** event objects |
| `id` | string, 1–128 **ASCII characters** matching `[A-Za-z0-9][A-Za-z0-9._:-]*`; globally unique, case sensitive |
| `timestamp` | UTC RFC3339 **Z only**: `YYYY-MM-DDTHH:mm:ssZ` or 1–3 decimal digits then `Z`; valid Gregorian date/time; no leap seconds, UTC offsets or zone abbreviations |
| `service` | lowercase ASCII matching `[a-z][a-z0-9_-]{0,63}` |
| `level` | exactly one of `debug`, `info`, `warn`, `error` |
| `message` | nonempty string, **1–2048 UTF-8 bytes**, no trimming or normalization |
| Event object | exactly the five named properties; no extras |
| Body | maximum **262,144 bytes** over HTTP |
| Timestamps stored | signed 64-bit Unix epoch milliseconds; canonical response renders `YYYY-MM-DDTHH:mm:ss.SSSZ` |

The validator must reject malformed dates and invalid Unicode representations consistently; don't rely on permissive automatic date parsers. Clarify in spec how escaped JSON surrogate pairs are handled and test them against both implementations. Use a strict supported date range (1970-01-01 through 9999-12-31 UTC inclusive) to keep JS integer conversion exact. Do not round sub-millisecond input; reject it.

**Success:** `201` with `{"accepted": N}` only **after SQLite transaction commit** for all N events. No partial success and no async fire-and-forget acceptance.

**Duplicates:** any repeated ID within the incoming batch or against already committed data causes `409` and leaves **every event in that request** uncommitted. No idempotent replay success. Use SQLite unique constraint as the final authority, not a race-prone check alone.

**Atomicity:** one HTTP batch maps to one SQLite transaction. Do not combine separate HTTP batches into the same transaction in A or B. Handle prepared-statement errors by rollback, and never acknowledge partial commits.

### 4.3 `GET /v1/logs`

Support only these query parameters:

| Param | Rule |
|---|---|
| `service` | exact case-sensitive match, same lexical validation as ingest |
| `level` | exact one of enumerated values |
| `from` | inclusive UTC timestamp lower bound, same format as ingest |
| `to` | exclusive UTC timestamp upper bound, same format as ingest |
| `limit` | integer decimal 1–500; default 100; reject negative, zero, NaN, floats and empty strings |

No duplicated query keys, unknown keys, or silently ignored invalid filters. When both time bounds are present, require `from < to`. Unbounded queries still return only the newest `limit` rows. **No pagination** in v1: document that long histories cannot be enumerated through this initial endpoint. Do not add a cursor without a separately tested contract amendment.

Sort by `(timestamp_ms DESC, id COLLATE BINARY DESC)` with a deterministic tie-break. Return `200` and `{"events":[...]}`, using canonical timestamps and original stored strings. `GET` is read-only. Use SQL bind parameters and deterministic index-aware query construction, not string-interpolated user input. Permit only a small known family of query templates if helpful to SQLite planner stability.

### 4.4 `GET /health`

Return `200` with `{"status":"ok"}` only after storage has opened, the schema has been checked, read/write workers are ready, and admission is enabled. Return `503` with a stable unavailable body during graceful shutdown or known worker/storage failure; if process is down, connection refusal is expected. Health is **readiness**, not a durability stress test. Do not run a disk write on every health check. Do not count health checks as benchmark application operations.

### 4.5 Error precedence and exact mapping

| Condition | Status | Code |
|---|---:|---|
| malformed JSON, invalid query syntax | 400 | `bad_request` |
| semantic event validation failure | 422 | `invalid_event` |
| missing/invalid required top-level shape | 422 | `invalid_batch` |
| body exceeds 256 KiB | 413 | `payload_too_large` |
| unsupported content type or encoding | 415 | `unsupported_media_type` |
| duplicate ID (including in one batch) | 409 | `duplicate_event_id` |
| pre-admission global/write/read limit reached | 429 | `overloaded` |
| known storage unavailable, writer/reader failed | 503 | `service_unavailable` |
| unexpected server error | 500 | `internal_error` |

Define a deterministic precedence for cases with multiple defects: the **global concurrent-request guard runs first**, so under complete saturation a malformed request may receive `429` before body parsing. For requests that pass that guard, use (1) unsupported content encoding/type, (2) raw size, (3) JSON parsing, (4) structural/field validation, (5) write/read queue admission, (6) database uniqueness/commit. Thus a syntactically invalid request that passes the global guard fails validation before write/read queue capacity matters. Note actual network or browser behavior for an oversized streaming body can vary; compare the promised status for completed framed requests, and document connection termination behavior separately.

Use stable, non-sensitive human-readable messages defined in `spec/errors.md`, including errors for unknown methods/routes. The test harness compares status and error codes; it may compare messages when required by the spec.

### 4.6 Connection and failure semantics

- A `201` guarantees the SQL transaction committed before the response was generated; with WAL + `synchronous=FULL`, the durability intent includes SQLite's configured sync behavior, subject to filesystem/hardware guarantees.
- Pre-admission `429` means **no write occurred**.
- A client disconnect or network timeout **after admission** may leave an ambiguous result. An event may commit even though the caller never received `201`. Never promise exactly-once delivery, and never claim that all non-201 outcomes imply no commit.
- Database errors during an uncommitted transaction must roll back; after an ambiguous transport failure, the external client must query by ID rather than blindly claim no commit.
- Shutdown stops new admission, waits for already accepted operations up to a documented grace period, and then exits. A forced kill before commit must not produce a partial batch.

---

## 5. SQLite contract and architecture parity

### 5.1 Shared schema

Create `storage/schema.sql` as the single authoritative schema. Recommended starting layout:

```sql
CREATE TABLE IF NOT EXISTS logs (
  id TEXT PRIMARY KEY COLLATE BINARY NOT NULL,
  timestamp_ms INTEGER NOT NULL,
  service TEXT NOT NULL COLLATE BINARY,
  level TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_time_id
    ON logs(timestamp_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_logs_service_time_id
    ON logs(service, timestamp_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_logs_level_time_id
    ON logs(level, timestamp_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_logs_service_level_time_id
    ON logs(service, level, timestamp_ms DESC, id DESC);
```

Set `PRAGMA user_version=1` using a safe schema-initialization transaction. The schema can additionally enforce `level` via `CHECK` but should not pretend all HTTP-level validation resides in SQL. Database values should be inserted by prepared statements only. Keep the four indexes initially; any index removal/addition is an architectural change requiring a new experiment, since it changes both reads and writes.

### 5.2 Shared SQLite configuration

- One writer connection, one dedicated reader connection; **two worker execution contexts** per implementation.
- WAL mode: `PRAGMA journal_mode=WAL` verified at startup.
- Durability: `PRAGMA synchronous=FULL` verified on every relevant connection.
- `PRAGMA busy_timeout=5000` milliseconds, both sides.
- Cache: set `PRAGMA cache_size=-2048` (KiB) on each connection, both sides.
- `PRAGMA wal_autocheckpoint=1000`, explicitly recorded, with the limitation that it is connection-local.
- Stable page size: 4096 bytes for newly created databases, verified before creating tables/entering WAL mode; use a prepared seed/snapshot, not unsafe on-the-fly page-size changes.
- Reader must not mutate storage; set `PRAGMA query_only=ON` and test it.
- Single transaction per POST batch; use explicit `BEGIN IMMEDIATE` / `COMMIT` or equivalent transactional API. Match transaction mode and rollback behavior, not just the number of SQL statements.
- No application-level merging of independent requests, caching queries in one backend only, or background speculative inserts.
- Include SQLite `integrity_check` in teardown verification; capture WAL checkpoint metrics when relevant.

**Important:** WAL permits readers and one active writer; it does not make SQLite a multi-writer database. An ever-present reader can delay checkpoint completion, so read transaction lifetimes must be bounded. Capture WAL size before and after runs and make checkpoint timing/configuration observable.

### 5.3 Threading, resource accounting, and admission

**For both A and B:**

```text
                   HTTP listener
                       |
               parse + validate
                       |
             global request guard
                  /          \
             POST            GET
              |               |
     write admission     read admission
   (count + byte budget)  (count bound)
              |               |
     dedicated writer    dedicated reader
       (1 connection)     (1 connection)
              |               |
            SQLite database in WAL mode
              |
       response only after result known
```

Frozen default resource controls (exact values also placed in `spec/runtime-defaults.json`):

| Parameter | Proposed value | Precise meaning |
|---|---:|---|
| POST max body | 262,144 bytes | raw HTTP body bytes |
| Max events / batch | 100 | reject 101 atomically |
| Global active HTTP requests | 256 | count from request admission until response settled, includes reads/writes |
| Outstanding admitted writes | 64 | **includes executing writer** and all queued batches |
| Outstanding write bytes | 8 MiB | sum of admitted request body bytes held until operation settles |
| Outstanding reads | 32 | includes executing reader and all queued read requests |
| Writer threads | 1 | one blocking SQLite connection |
| Reader threads | 1 | one blocking SQLite read connection |
| SQLite busy timeout | 5,000 ms | both storage connections |
| Graceful shutdown grace | 10,000 ms | bounded wait for already-admitted work |

**Do not merely use an unbounded channel and call it bounded because the worker is single-threaded.** Admission tokens must be acquired *before* queuing and released exactly once when processing settles. The Node `Worker.postMessage` channel is not implicitly bounded: a budget in the HTTP main thread must prevent unlimited outstanding messages. The Rust mpsc channel must likewise respect count and byte permits. Track ownership of requests in flight, queued, executing, completed, disconnected, and shutting down. Protect admission updates from double release, integer overflow, and race conditions. No waiting indefinitely for a permit: reject immediately with the specified overload status.

Run read SQL off Node's request event loop using a dedicated read `Worker`, and off Tokio's runtime threads using a dedicated blocking read thread. Do not use `spawn_blocking` to spawn unlimited per-request SQLite operations or run `rusqlite` in async request handlers. Consistency of read strategy matters for the comparison. Production target is one process per service; TypeScript's worker threads are included in the same process RSS.

When a client disconnects after admission, **do not assume canceling the HTTP future cancels an in-flight SQL transaction**. The permit and transaction must have a single owner and release through completion or controlled worker failure. Track commit outcomes even when response delivery becomes impossible.

### 5.4 Startup, failure, shutdown

- Do not serve traffic until schema and both workers have initialized and acknowledged readiness.
- Fail startup rather than silently falling back to in-memory storage or a different DB path.
- Writer or reader thread death transitions readiness to failed; reject new operations and settle waiters deterministically. Do not restart workers silently during benchmark runs.
- Trap SIGINT/SIGTERM. Stop taking new requests, return 503 to racing admitted health requests where possible, drain existing work for up to 10 seconds, close DB and network cleanly; distinguish exit codes for graceful vs fatal.
- If the grace deadline is exceeded, explicitly report abandoned/ambiguous operations and exit; never forge successful responses.
- `SIGKILL` cannot be intercepted; tests must verify recovery independently after forced termination.

---
## 6. Phase-by-phase implementation plan and gates

Follow these phases in order. The *exit gate* of a phase is not a suggestion; it is the proof required before proceeding. Plan documents alone do not satisfy implementation gates.

### Phase 0 — Environment reconnaissance and skeleton

**Actions**

1. Inspect branch/worktree, existing files, git remotes (do not change), and tool availability. Print actual versions and any native-module constraints.
2. Create `.gitignore` that excludes `node_modules/`, `target/`, `.venv/`, local `.env` files, SQLite db/WAL/SHM files, generated runs, and temporary fixtures while retaining deterministic small sample data and reviewed summaries.
3. Pin compatible Node 26 LTS patch, Rust stable patch/channel, npm packages, k6 major/minor, and Python reporting requirements after verifying they install on the actual host. Record platform restrictions (Mac ARM64 vs Linux x86_64) rather than silently mixing results.
4. Set up package/workspace manifests, `rust-toolchain.toml`, Makefile, formatting/linting, and minimal `AGENTS.md` with rules from Section 0. Avoid auto-generated boilerplate unrelated to the project.
5. Add a smoke-able `scripts/check-env` and root README describing the project *before* claims or benchmarks exist.
6. Create `docs/decisions.md` with compact ADR-style entries for major choices and known tradeoffs.

**Exit gate:** repository parses/builds where applicable, dependency installation reproducible from locks, `make doctor` reports truthful versions, and `git diff --check` is clean. Record anything not possible locally.

### Phase 1 — Contract-first design and external test harness

**Actions**

1. Author full OpenAPI 3.1 specification for three endpoints, schemas, response codes, strict limits, and examples; use `spec/behavior.md` for semantics OpenAPI cannot fully express (atomicity, read order, ambiguous timeouts, shutdown).
2. Implement shared schema and initial settings; test against a temporary SQLite database from a separate fixture/inspection tool.
3. Build a **black-box TypeScript test harness** that starts a supplied compiled service binary as a subprocess on a free loopback port; waits for health readiness with a deadline; issues HTTP requests; inspects the DB separately when the service is stopped; tears down subprocess and temp directory reliably.
4. Parameterize by `RUSTBUCKET_TARGET=typescript|rust` and explicit binary paths. Shared test assertions must not contain conditional expected behavior by language. The only target-specific logic allowed is process launch/termination and diagnostics.
5. Build deterministic fixture builders: known valid events, time ties, unicode byte limits, duplicated IDs, malformed JSON, boundary bodies, malformed dates, and predictable query results.
6. Add static spec validation, schema hash check, and test-catalog mapping (each behavior requirement links to one or more test IDs).
7. Include `tests/interop` plan specifying safe handoff between closed processes on the same SQLite database.
8. Build fake process stubs if necessary solely to validate harness teardown/timeouts, not to claim the real API suite passes.

**Required test cases (minimum categories):**

| Group | Mandatory cases |
|---|---|
| Ingestion happy path | one event, max batch, correct accepted count, canonical timestamps, unicode payload |
| Structural rejection | empty array, >100, missing fields, wrong types, unknown properties, invalid enum, nulls |
| Exact limits | 262,144-byte body boundary, one byte beyond, UTF-8 multi-byte message at boundary, ID length, service length |
| Dates | leap day, impossible dates, leap second, negative/positive offsets rejected, >3 fractional digits, canonical normalization |
| Duplicate handling | duplicate inside batch, existing DB ID, batch with one pre-existing ID and new IDs, concurrent duplicate attempts |
| Atomicity | invalid event in middle of batch; failed unique constraint after preceding attempted statements; no partial rows |
| Query | each filter, combinations, UTC boundaries inclusive/exclusive, equal timestamps tie by ID, default/max limit, unknown/duplicate query params |
| HTTP | malformed JSON, wrong content type, unsupported encoding, unknown route, method mismatch, response error codes |
| Concurrency | concurrent distinct posts, duplicate race, heavy reads alongside writes, deterministic result ordering |
| Restart | commit/close/restart/retrieve; exact DB path shared |
| Failure | queue rejection, worker failure, database open/read-only error, shutdown and forced kill |

**Exit gate:** full specification and executable black-box harness exist. Tests should be red against missing service; expected reds are documented. Do not weaken failures to make an unfinished service appear green.

### Phase 2 — Competent TypeScript baseline (A)

**Build order**

1. Config loader validates defaults, bind address/port, database path, and explicitly allowed benchmark/test overrides.
2. SQLite initialization verifies schema version and pragmas. Establish a dedicated writer `Worker` with prepared SQL insert and commit semantics, and dedicated reader `Worker` with parameterized query templates.
3. Implement strict request validation independent of Fastify's permissive defaults; build canonical shared error response helpers.
4. Implement admission budgets (global, write count/bytes, read count). Include deterministic cleanup on timeout/disconnect, worker failure, and shutdown; make worker messages carry unique correlation IDs.
5. Implement `/health`, `POST /v1/logs`, and `GET /v1/logs` with the exact frozen contract.
6. Add structured diagnostic logging (`request_id`, method, status, duration, rejection reason, queue stats when useful). Never log raw event messages or secrets by default.
7. Implement startup readiness state machine; fatal worker failure behavior; SIGTERM/SIGINT drain and exit.
8. Add unit tests for date parsing, byte length, permit lifecycle, SQL query construction, and state transitions.
9. Run full external contract suite, restart tests, and basic simultaneous read/write stress.
10. Resolve every discrepancy before optimizing. Benchmark TypeScript in compiled production mode, never in `ts-node`, `tsx --watch`, or a dev hot-reload server.

**TypeScript-specific traps to guard:** Node string `.length` counts UTF-16 code units, not UTF-8 bytes; `Date.parse` is too permissive alone; Fastify default validation error formats are not the contract; default body limit is not automatically the specified 256 KiB; `Worker.postMessage()` has no intrinsic bounded queue; exiting a worker is not proof a transaction completed; better-sqlite3's synchronous calls must be confined to dedicated workers; correlation IDs and permit release cannot depend on the request socket remaining connected.

**Exit gate:**

- Production build starts and both workers report ready.
- `make test-ts` + `make test-recovery` (TS portions) green with actual test counts recorded.
- Independent query of DB confirms committed rows, rollback, and correct indexes/version.
- No unbounded queue or known stuck request on worker death.
- Capture `git rev-parse HEAD`, dependency/runtime versions and schema hash.
- Create an actual **local** Git tag `baseline/typescript-v1` pointing to the fully verified commit (if authorized and worktree clean). Treat this tagged code and contract as **A**; do not change it in place for the primary A/B comparison.

### Phase 3 — Measurement tools and *preliminary* A baseline

**Actions**

1. Create deterministic workload dataset generator with a fixed seed. All write IDs must be globally unique across scheduled requests, phases, and repeats; distinguish retry behavior from duplicate testing. Log generator seed and fixture hash.
2. Implement k6 read, write, mixed, and overload scenarios. Use `constant-arrival-rate` (or `ramping-arrival-rate` for a declared capacity experiment), not a closed-loop fixed-virtual-user test for primary comparisons.
3. Implement `bench/runner` orchestration: verify `doctor`, build once, prepare database snapshot safely, launch service, warm up, measure, cool down, gracefully stop, verify DB, write atomic result manifest, clean up.
4. Implement process RSS/CPU sampler with monotonic timestamps; distinguish total process RSS, peak RSS, CPU user/system time, file/WAL size, and optional JS-specific diagnostics. Do not use Node heap statistics as a proxy for full TypeScript process memory.
5. Verify generator calibration: k6 can meet offered rate with `dropped_iterations=0` in normal equal-load runs and sufficient VUs. Capture generator CPU and its own saturation. Failed calibration invalidates a comparison.
6. Run a **small, actual** TypeScript-only baseline campaign on the available host. Save raw artifacts, commit metadata, SQL settings, command line, workload config, seed, env, and test output. Label it preliminary until A and B are interleaved under the same final conditions.
7. Validate report parser with the real generated files. Use placeholder/TBD for metrics not yet run, not made-up values.

**Exit gate:** a second run with the same fixture and workload produces a complete, parseable manifest, no missing samples, correct DB verification, and a reproducible command. The benchmark runner detects missing k6 and other dependencies as a failure, not success.

### Phase 4 — Independently implemented equivalent Rust backend (B)

**Build order**

1. Implement Rust config loader and startup state with the frozen defaults and explicit override validation.
2. Implement exactly one blocking writer thread and one blocking reader thread with separate `rusqlite::Connection`s; feed them through bounded, permit-governed request channels.
3. Translate validation to explicit Rust rules and Serde data types while preserving strict shape, UTC parser behavior, UTF-8 byte rules, and stable error catalog. Reject unknown fields via Serde configuration or explicit validation.
4. Implement Axum handlers and same success/error JSON. Keep Tokio workers free of blocking SQLite calls.
5. Implement write transaction + unique error mapping + rollback; read query construction with bind parameters and same SQL ordering.
6. Implement queue admission count/byte accounting, disconnection semantics, readiness, fatal thread errors, and graceful shutdown.
7. Add Rust unit tests for validation, queue admission, SQL and lifecycle logic. The **external contract suite remains the authority** on API parity.
8. Run each shared test against B. Correct code; **do not edit expected responses to accommodate the new implementation** unless a documented, versioned contract flaw exists, in which case rerun A with the amended contract and invalidate older comparisons.
9. Perform interoperability test `TS writes -> clean stop -> Rust reads/writes -> clean stop -> TS reads` against one DB path. Verify index/schema hash, all exact events, and duplicate constraint across versions.
10. Run crash and overload tests for B using the same harness, thresholds and fixtures as A.

**Rust-specific traps to guard:** `rusqlite::Connection` is not a shareable concurrent connection; do not wrap a single connection in a contentious mutex across async handlers. Avoid unbounded task spawning, hidden cloning of large request payloads, or silently changing queue capacity. Ensure held admission permits outlive dropped Axum HTTP futures until the writer's work is resolved. Keep error mapping precise and honor the same transaction and checkpoint strategies.

**Exit gate:** `cargo fmt --check`, `cargo clippy -- -D warnings` where configured, release compilation, Rust unit tests, the entire unchanged shared contract/recovery suite, and interoperability test all green. Record hashes and actual verified test counts. Mark this commit/config as **B-equivalent**. No Rust-specific throughput tuning before the A/B comparison.

### Phase 5 — Final matched A/B experimental campaign

**Prerequisites:** frozen A and B builds, green contract+recovery+interop tests, calibrated runner, fixed workloads and service-level objectives committed **before** seeing results, and an environment suitable for controlled measurements.

**Actions**

1. Rebuild the **frozen A commit/tag** and B commit in release/production configurations. Do not compare a stale A run from weeks earlier against a fresh B run on a changed machine.
2. Re-run the exact same fixtures, SQL schema, SQLite settings, database snapshot, warmth protocol, offered rates, and measurement window for both.
3. Execute >=5 independent trials per implementation/workload as a starting point, **interleave order** (`A,B,B,A,A,B...` or reproducibly randomized and logged) to reduce time-of-day drift. Ensure repeat trial IDs and manifest references are distinct.
4. For equal-load comparisons, require comparable actual offered traffic and zero (or predefined tiny tolerated) generator-side dropped iterations. If backend saturates, label that load overloaded rather than comparing successful latency as though work completed equally.
5. Collect both successful response latency and explicit rejection/timeout/error rates. A low p95 among surviving success responses is not a win if most requests were rejected.
6. Independently verify every `201`-acknowledged event ID is present exactly once in the persisted DB. For ambiguous/disconnected requests, report unknown outcome rather than falsely asserting absence. Check database integrity and log/file sizes.
7. Analyze raw data using a reproducible Python script. Capture per-run values first, then summarize across independent runs (median, range/IQR, uncertainty where justified). Do not treat millions of requests in a single run as millions of statistically independent trials.
8. Compare equal-workload idle RSS, steady RSS, peak RSS, CPU use, successful events/s, p50/p95/p99 POST and GET latency, error/rejection rates, and persistent correctness. Include absolute differences and denominator-explicit percentages.
9. Measure capacity in a **separate** experiment with a fixed, predeclared pass/fail SLO; increase arrival rate in predefined steps and find highest rate meeting all gates. Do not retroactively choose favorable latency targets.
10. Investigate bottleneck evidence: SQLite commit latency (diagnostic outside or carefully non-invasive inside benchmarks), write queue occupancy, CPU, WAL size and checkpoint frequency, DB lock waits, and saturated generator. Explain when these observations are hypotheses rather than proven causes.
11. Preserve raw and cleaned results in immutable named experiment directories, with hashes and exact commands. Review charts for misleading axes or missing/error observations.

**Exit gate:** complete A/B manifests, per-run raw measurements, comparable workloads, all correctness checks, rendered plots, and documented confounders. If the environment is inadequate (e.g. busy laptop, power-mode changes, CPU thermal throttling, k6 host interference), label results exploratory and **do not make headline general performance claims**.

### Phase 6 — Clearly separated optional Rust optimization (C)

This phase is **optional** and must follow the frozen A/B results, never silently modify B.

1. List bottleneck hypotheses supported by A/B evidence. Rank by potential improvement, risk to contract, and effort.
2. Choose **one change at a time** (e.g. avoid unnecessary JSON copies, adjust prepared statement reuse, improve query path, optimize object allocations). Do not assume batching across different HTTP requests is contract-neutral; introducing it changes transaction/acknowledgment characteristics and must be clearly documented as a distinct architecture.
3. Change Rust only, save an explicit C commit/config with a single optimization note.
4. Run the exact contract, recovery, and interop suites again. Compare B versus C under matched conditions with the same fixed workload; record regressions and rollback if net-negative.
5. If multiple changes are explored, use separate variants/commits. Never label the aggregate A-to-C improvement as purely the effect of a language rewrite.

**Exit gate:** one or more individually measured, verified C variants *or* a documented decision to stop because A/B results do not justify further effort.

### Phase 7 — Documentation, CI, final review

1. Provide final clean README with architecture diagram, API curl examples, how to run A/B, how to run contract tests, how to reproduce and interpret benchmarks, and **measured** summary only where evidence exists.
2. `docs/architecture.md`: request/worker/database paths, admission budgets, memory ownership, persistence/commit boundaries, source files and tradeoffs.
3. `docs/migration.md`: what changed and stayed fixed, Git tags/commit hashes, actual implementation differences, parity caveats, migrations, and potential hidden confounders.
4. `docs/methodology.md`: hardware, operating system, kernel, runtime/compiler versions, SQLite versions, CPU power settings, scripts, fixtures, environmental controls, run order, duration, throughput method, latency classification, generator drop policy, statistics, limitations.
5. `docs/final-report.md`: empirical question, hypotheses, table of A/B/C (where run), meaningful charts, failure modes, positive and negative outcomes, bottleneck interpretation, practical verdict and limitations. *A null result is valid.*
6. `docs/ai-workflow.md`: real examples of generated-code review, failures, fixes, independent tests and human decisions; no synthetic narrative or claims about work never performed.
7. `.github/workflows/ci.yml`: lockfile install/build, TS lint/typecheck/tests, Rust fmt/clippy/test, external black-box contract tests A/B, interop, limited deterministic recovery tests. Use pinned action versions and least-privilege permissions, timeouts, clean temp DBs, clear artifacts on failure. Do **not** treat noisy CI microbenchmarks as publication-quality performance numbers.
8. Add at least one truthful end-to-end example from clean checkout to API request, database restart, and rerun of a small benchmark. Avoid changing behavior while writing final documentation unless tests are rerun.
9. Run `make verify`, run a fresh clean-build test, inspect repository for accidental secrets/giant raw run files, check Git diff, validate all README commands. Produce a final audit matrix mapping claims to source artifacts/tests.

**Final gate:** all mandatory tests pass; required sources and scripts exist; docs show current actual architecture; raw measurements reproduce figures; no unsupported winner claims; no undocumented benchmark deviations; no accidental local/private data or artifacts committed.

---

## 7. Deterministic failure and recovery testing

Tests of process death must be reliable, not a sleep-based guess. Build a **test-only synchronization mechanism** which exists only in test builds or is activated under explicit tightly scoped test configuration bound to loopback. Ensure production/benchmark binaries do not expose control endpoints or hooks.

**Required controlled points**:

- After POST passed validation **but before admission**: test rejection without database mutation.
- After admission but before transaction starts: verify cleanup on worker/process termination.
- During multi-row transaction, before commit: externally kill the service and confirm no partial rows survive restart.
- Immediately **after COMMIT succeeds but before success response**: externally kill and confirm persisted batch may exist without observed `201` (demonstrating ambiguity).
- During graceful shutdown with queued and active writes: verify already-admitted operations settle or are reported ambiguous by deadline, and new admissions stop.
- After writer/reader crash: verify service readiness fails, queued requests are settled/failed, and no admission tokens leak.

Fault harness must handshake: send a request, await the *specific barrier reached* signal from the server/test worker, then issue a termination command. Never assume the server reached the critical section just because `sleep(100)` elapsed. Use finite timeouts, process groups, cleanup and unique scratch directories. Test hooks must be excluded from measured builds or conclusively disabled and recorded.

**Recovery assertions:** inspect with an independent SQLite connection **after** process termination and restart. Confirm `PRAGMA integrity_check`, exact expected rows, no duplicates, and correct schema. Distinguish restart persistence (process failure) from hardware power-failure durability: the latter cannot be proven by a simple `SIGKILL` test.

Add a bounded stress loop with deterministic seeds to detect permit leaks, nondeterministic duplicate races, and worker lifecycle failures. Archive seeds for any flake and make it replayable. Do not accept flaky tests as green simply by retrying until success.

---
## 8. Benchmark protocol — exact experiment rules

### 8.1 Separate the research questions

**Experiment E1: equal-workload efficiency.** Given the same configured arrival rate, batch size, payload distribution, database starting state, and duration, compare total resource cost and completed work. This is the **primary** project result.

**Experiment E2: capacity.** For each backend, independently find the highest offered rate satisfying a fixed published success/latency/correctness SLO. Not the same as E1. Report both *offered rate* and *successfully committed rate*.

**Experiment E3: overload and recovery.** Intentionally exceed capacity with the same overload profile, observe bounded resource usage and rejection, then step down to a stable rate. Present recovery time and persistence checks. Neither a faster rejection response nor successful-only latency is sufficient evidence of increased capacity.

**Experiment E4: optional C tuning.** Only after E1–E3 is complete, rerun a matching subset of the frozen workload on equivalent B and tuned C.

### 8.2 Versioned workload profiles

Design workloads as versioned JSON definitions in `bench/workloads/*.json` and a common generator implementation, with an exact seed and payload distribution. The following is a **starting design**, not a claim that rates are suitable for this machine; rate calibration must happen before freezing final profiles:

| Profile | Request distribution | Batch sizes | DB initialization | Primary purpose |
|---|---|---|---|---|
| `idle` | no requests except setup/health | n/a | small ready DB | idle RSS / background CPU |
| `write-small` | 100% POST | 1 event | empty DB each trial | per-request overhead, commit latency |
| `write-batched` | 100% POST | 50 events | empty DB each trial | event throughput and per-batch efficiency |
| `read-filtered` | 100% GET | n/a | **100k** deterministic rows | indexed filtered read latency |
| `mixed-80w-20r` | 80% POST, 20% GET | 10 events/write | same deterministic seed DB | writer/reader contention |
| `mixed-20w-80r` | 20% POST, 80% GET | 10 events/write | same deterministic seed DB | read-heavy concurrency |
| `overload-step` | committed mixed profile with rate steps | as defined | deterministic snapshot | queue limits + saturation/recovery |

The 100k seed database is intentionally small enough for ordinary workstations but large enough to exercise indexes. If a workload is too trivial on measured hardware, increase the dataset **before** final experiment freeze for both sides and document it. Do not grow a dataset for Rust but not TypeScript. Use consistent query selectivity (common and rare services, levels, timestamps) and record selectivity distribution. Use realistic short/long messages, non-ASCII messages, service cardinality, and time ties; ensure each profile is exactly reproducible.

For long trials, a controlled dataset can grow during measurement. Start both trial variants from the same snapshot and follow the same request stream distribution. Do not include accumulated data from prior trials. SQLite DB resets must be safe: stop all connections, checkpoint if needed, then use SQLite backup APIs / offline prepared snapshots; never copy only `.db` while live WAL data may be uncheckpointed.

### 8.3 Duration and rate design

- **Smoke**: 10–15 seconds, low arrival rate, **never a published benchmark**.
- **Warmup**: target 30 seconds at declared workload/rate before collection, using unique warmup event IDs. Warmup writes become part of the measured starting state; use same warmup process for both sides.
- **Measured steady state**: initially 120 seconds for each load point, longer if noisy/drifting. Keep duration identical across backends within each profile.
- **Cooldown/recovery**: initially 30 seconds or until a predeclared recovery gate is reached; record cases that fail to recover by deadline.
- **Replications**: minimum five independent A and five independent B trials per primary profile, interleaved or randomized with logged order.
- **Rates**: choose using a preliminary pilot; freeze actual numeric rates and SLO in `bench/workloads` **before** final A/B runs. Suggested structure: low (~25% of both sides' pilot sustainable rate), medium (~50%), high (~75%), plus independently searched capacity. These are design heuristics, not numerical results.
- **SLO example to freeze after calibration**: generator start drop rate 0 in valid E1; POST successful-request p95 < 500ms, GET successful-request p95 < 250ms; HTTP success rate >= 99%; zero unexpected 5xx; zero acknowledged-event loss; no unbounded resource growth. The final committed SLO and thresholds must be stated before E2 measurement and not retroactively altered to crown a winner.

Avoid overbuilding a combinatorial workload matrix; the above profiles and three controlled E1 load points (where suitable) are enough. Benchmark every relevant variation **only if** there is time and results remain reproducible. Smaller rigorous evidence beats dozens of incomparable runs.

### 8.4 Generator fidelity / coordinated omission

Use k6 arrival-rate executors. For each run capture:

- requested schedule/rate;
- intended/scheduled iteration count where known;
- started iterations, completed requests and status distribution;
- `dropped_iterations` and VU allocation;
- network errors/timeouts and missing responses;
- latency by endpoint **and status class** (201 vs 429 vs 503 vs timeout; GET 200 separately);
- bytes transferred, request body size distribution, and event count per POST;
- generator-side CPU/RSS if available, plus load-generator host and network distance.

**An iteration not started by k6 is not a server rejection.** Record it separately and mark E1 invalid if generator under-provisions VUs or reaches its own resource ceiling. If backend slowness forces VU exhaustion despite a calibrated generator, report that overload signal explicitly. For successful latency comparisons use only successful outcomes while **also reporting all non-success outcomes** prominently; never drop 429/503 from the failure-rate accounting. Avoid misleading global `http_req_duration` percentiles that mix quick rejections with slow successful commits.

**IDs:** generate deterministic event IDs from **paired trial index** (same for A and B), workload phase, scenario name, and global test-iteration index. IDs must be unique within each independently restored trial database, including warmup and measurement; the same paired trial must present **exactly the same IDs and payloads** to A and B. Avoid ambiguity between k6 per-VU iteration and global scenario iteration. In mixed tests, drive workload selection from a seeded, deterministic schedule or sequence, not unseeded `Math.random`. Benchmark request routing and payloads must be the same algorithm and seed for A and B. Log actual per-run request counts so any divergence is observable.

### 8.5 Memory, CPU and storage measurement

Define metrics precisely before coding charts:

- **Idle RSS:** stable process resident set after initialization, sample distribution over a declared idle window.
- **Steady RSS:** median sampled process RSS during the measured window, with peak and range separately.
- **Peak RSS:** maximum observed RSS sample; state sampler interval and that sampled peak may miss transients.
- **CPU:** process user/system CPU time converted to cores-equivalent utilization over the window. Record host logical cores and clock/power state; do not compare percent CPU without a denominator definition.
- **Process scope:** whole service process **including its threads**; if a runner creates child processes, include them or explain. Do not compare Node heap-only measurements with Rust process RSS.
- **System memory:** optionally record host available memory to flag page-cache effects, but distinguish it from process RSS.
- **Storage:** DB/WAL/SHM file sizes, logical stored event count, `integrity_check`, SQLite version/settings, relevant checkpoint statistics and WAL growth.
- **Latency:** per-request wall time from the client, labeled by method/status; not only internal handler timing. p50, p95 and p99 with sample counts; use a meaningful p99 sample size.
- **Throughput:** successful POST requests/sec, **accepted events/sec**, successful GET requests/sec, offered requests/sec, and explicit rejections/sec. Clarify if writes include committed events or merely handled HTTP requests.

Use a process sampler (Python `psutil` where available or a documented OS-specific fallback) with a 100–250ms sampling interval where overhead permits. Sample in a separate process, prove it does not dominate tiny workloads, record missed samples, and never mistake `ru_maxrss` units across macOS/Linux. Validate tools with one known running process. If the experiment executes on macOS ARM, label all results macOS ARM; do not mingle them with Linux x86_64 in one A/B chart or claim cross-platform ranking.

### 8.6 State/control fairness checklist

Before **every** A/B trial, assert and capture:

- Git SHA and binary hash; compiled production TS vs Rust release; no debug overlays, tracing-heavy dev mode or test fault hooks.
- Same machine class, OS version, cores, power mode, environment variables and direct network path.
- Same schema hash, DB seed hash, indexes, page size, `journal_mode`, `synchronous`, busy timeout, cache and checkpoint settings.
- Comparable SQLite native version and compile options where achievable; discrepancies flagged.
- Same request body limit, event limits, queue count/byte budgets, read/write worker count, shutdown behavior.
- Same warmup and measurement windows, arrival rate and generator settings, query selectivity and deterministic dataset.
- No concurrent unrelated heavy processes or changing local laptop battery/low-power behavior if measurements are presented as controlled.
- Same logger verbosity and runtime diagnostics enabled; no extra probe in one process only.
- Load generator headroom, dropped iteration threshold, clock/sampling availability.
- Saved accepted-event IDs and independent SQLite verification after shutdown.

If an invariant differs, **fail or flag** the trial before combining it in the summary. Document deliberate differences inherent to runtime/framework instead of trying to hide them.

### 8.7 Example machine-readable manifest

Each measured trial gets a directory such as `results/raw/2026-11-13-run-001/` with a manifest (example keys, not fake evidence):

```json
{
  "status": "example-schema-only",
  "experiment": "E1",
  "variant": "A-typescript",
  "run_id": "run-001",
  "git_sha": "ACTUAL_SHA_FROM_RUNNER",
  "binary_sha256": "ACTUAL_HASH_FROM_RUNNER",
  "platform": {"os": "ACTUAL_OS", "arch": "ACTUAL_ARCH"},
  "runtime": {"version": "ACTUAL_VERSION"},
  "sqlite": {"version": "ACTUAL_VERSION", "pragmas": {}},
  "contract_sha256": "ACTUAL_HASH",
  "schema_sha256": "ACTUAL_HASH",
  "fixture_sha256": "ACTUAL_HASH",
  "workload": {"profile": "write-small", "seed": 12345, "target_rps": null},
  "durations_seconds": {"warmup": 30, "measure": 120},
  "validity": {"checks_passed": false, "reasons": ["template only"]},
  "artifacts": ["k6-summary.json", "requests.ndjson", "process-samples.csv", "db-verification.json"]
}
```

The actual runner must populate real values and add wall-clock UTC timestamps, monotonic phase offsets, machine info, exact command, app/config env (non-secret), HTTP outcome counts, k6 drops, DB counts, raw artifact hashes, and validity notes. Write manifests atomically and retain an **invalid** marker for failed runs instead of deleting evidence. Compress large request-level raw files if necessary; keep tiny example results in Git only when clearly identified as examples. Do not check in multi-GB raw performance output.

### 8.8 Charts and analysis

Generate plots from raw results using scripted data analysis (e.g., pandas/matplotlib, pinned in the report requirements file). Required final figures:

1. Idle / steady / peak RSS for A and B (with per-run spread).
2. Successful event throughput versus **offered** event rate, with rejection/timeout rate visible.
3. p50/p95/p99 POST latency at equal offered load; GET separately.
4. CPU cost for the same workload and, where useful, CPU-seconds per 1,000 successfully committed events.
5. Capacity curve and SLO boundary, with generator drops marked.
6. Overload/recovery timeline of RSS, successful throughput, rejection rate (and queue occupancy if sampled fairly).
7. Optional B-versus-C deltas, always separate from primary A/B figures.

For memory differences, state `100*(RSS_B - RSS_A)/RSS_A` and whether lower is better; for throughput, state `100*(Throughput_B - Throughput_A)/Throughput_A`. Provide absolute values alongside percentages; distinguish requests/sec from events/sec. Show errors and measurement uncertainty. Use per-trial median and dispersion, and optionally bootstrap intervals over **independent trials**, not over correlated individual requests. Five trials produce limited confidence; avoid overstating statistical significance.

Use labels like **measured on [exact host, date, binaries]**. Do not say “Rust is 3x faster” unless the relevant metric truly supports it and the workload/limit is explicit. If either implementation spends most of its time waiting for SQLite fsync, say that and show evidence. If nothing improves enough to matter, recommend against migration under this workload.

---

## 9. CI, security and evidence quality

**CI test matrix:** pinned supported Node and Rust toolchains (one primary canonical version per run); npm clean install from lockfile; TS typecheck/lint/format/build and unit tests; Rust locked build/fmt/clippy/test; shared contract suite on both processes; interop suite; deterministic crash tests with Linux process groups; schema/API spec validation; README-command smoke test. Set realistic per-job timeouts, don't let orphan processes survive jobs, and upload useful failing logs without private payloads. Use minimal `contents: read` permissions, avoid privileged workflows and third-party actions without pinned trusted revisions.

**Security quality bar:** strict input validation **rejecting duplicate JSON object keys** at all levels with explicitly tested duplicate-aware parsing, bounded request bodies, count+byte admission limits, no dynamic SQL values, defaults bound to localhost, only synthetic test data, no raw message body in diagnostics, deterministic error bodies, no internal stack traces to clients. Document that public exposure requires additional production protections.

**Concurrency review:** request cancellations, admission permit leaks, duplicate insertion races, writer death, graceful drain, double send/response, bounded channels, read/write lock contention, and transaction rollback. Prefer explicit ownership/lifecycle state machines to ad hoc Boolean flags.

**Dependencies and licenses:** generate dependency inventory, inspect npm/cargo audit outputs when tooling is available, document meaningful findings and triage; do not assert vulnerability-free merely because the tool was not available. Add an appropriate license only after verifying repository intent; do not insert fictional authorship or company details.

**Claims-to-evidence matrix:** every important README claim must point to a test, commit, or benchmark artifact. Examples:

| Claim | Evidence required |
|---|---|
| API compatible | shared contract suite, both targets, exact SHA |
| Persistent | stop/restart + direct SQLite inspection |
| Atomic batches | rollback and fault tests |
| Bounded under overload | load/rejection + queue/memory time series |
| Better RSS | matching A/B run directory and sampled metrics |
| Better sustainable throughput | predeclared SLO + capacity traces |
| Safe migration | interoperability TS→Rust→TS + schema hash |
| Reproducible | successful independent invocation from README using pinned tools |

---

## 10. Decision rubric and final technical report

The report must lead with the research question, constraints and **observed** results. It must contain:

1. **What changed:** request handler/runtime/serialization/worker mechanics, while schema/contract/DB settings remained constant.
2. **Exact environment:** platform, versions, compiler settings, workload seed, source hashes, run dates and repetition count.
3. **Correctness:** contract/recovery/interop results with failure details, not just a green badge.
4. **Measured result table:** workload, offered RPS, A and B RSS, A and B successful event throughput, p95/p99 successful latency, CPU, rejection/error rates, dispersion and valid sample sizes.
5. **Qualifiers:** generator drops, native SQLite version mismatch, OS caching/temperature variation, correlated requests, storage bottleneck, and limits of single-host tests.
6. **Cost/complexity:** rough implemented LoC by language, dependency counts, build/runtime complexity, development time if reliably tracked, migration friction, likely maintenance consequences. Never fabricate time spent or interpret LoC as productivity proof.
7. **Decision:** migrate or retain TypeScript **for this use case** and conditions, with rationale. Include cases where opposite decision might follow (larger scale, different DB, less synchronous fsync, different read/write ratio).
8. **Optional C:** separate clearly from A/B and explain every tuning change.
9. **Reproduction instructions:** one path from checkout to raw data and one path to figures; small smoke fast path and full campaign path.

Recommended final verdict categories:

- **Strong migration case:** contract passes, substantial reproducible resource/capacity benefit, no unacceptable regressions, complexity justified.
- **Conditional migration case:** measurable benefit only under certain workloads or constraints, with explicit tradeoffs.
- **No case for migration:** bottleneck elsewhere, small/no net benefit, or regressions/maintenance overhead dominate.
- **Inconclusive:** environment/calibration/evidence insufficient; no performance recommendation yet.

Do **not** encode arbitrary percent thresholds as universal proof. If a decision threshold is needed for a business recommendation, define it before analysis and explain why; don't reverse-engineer it from the winning number.

---

## 11. Explicit stop/go checklist for Codex

Before declaring done, verify each box with actual evidence:

- [ ] Clean setup instructions work and versions are pinned/recorded.
- [ ] Contract, default limits, error catalog and schema are complete and frozen/versioned.
- [ ] Shared tests run against any target without target-specific expected outputs.
- [ ] TypeScript backend in production build passes contract/restart/crash/overload tests.
- [ ] True bounded writer admission (count + aggregate bytes) implemented and verified.
- [ ] Read operations are separately bounded and off the HTTP async execution path.
- [ ] SQLite WAL/FULL, busy timeout, cache, checkpoint and schema settings verified.
- [ ] TypeScript baseline **tag and SHA** captured, and early TS measurements are real.
- [ ] Rust backend passes unchanged common tests and native Rust lint/unit tests.
- [ ] TS → Rust → TS handoff on same SQLite DB passes with processes stopped between handoffs.
- [ ] Failure injection barriers are handshake-based and excluded from benchmark builds.
- [ ] Generator measured and tuned; E1 run validity handles `dropped_iterations`.
- [ ] Final A/B interleaved trials have same input DB state, settings, host, workload and durations.
- [ ] All successful 201 acknowledgments checked against persisted DB contents.
- [ ] RSS/CPU and latency are measured with clear definitions, units and classifications.
- [ ] Error/rejection rates are plotted next to successful-request latency.
- [ ] Raw data, valid/invalid manifests, SHA hashes and charts exist and can be regenerated.
- [ ] Optional C optimization separated from equivalent B; if unimplemented, marked not run.
- [ ] CI tests correctness only; no CI-host performance claims.
- [ ] README, architecture, methodology, migration, limitations and AI workflow match reality.
- [ ] Git worktree is clean/known; no secrets, personal logs, massive generated runs or unsupported claims.
- [ ] Any unfinished item is reported truthfully with reproduction steps, not marked complete.

---

## 12. How to communicate after each Codex milestone

Provide a compact, concrete report:

```text
PHASE: [number and name]
STATUS: PASS | BLOCKED | PARTIAL
IMPLEMENTED: [actual code/features]
FILES: [key paths]
COMMANDS RUN: [commands and exit/results]
TESTS: [actual counts, passed/failed/skipped]
EVIDENCE: [commit SHA, tags, artifact paths, hashes]
DEVIATIONS: [contract/design changes or environmental caveats]
RISKS: [remaining specific concerns]
NEXT: [single next phase or blocker resolution]
```

Do not output success theater. If the environment cannot install dependencies, run k6, create tags, or support a reliable host benchmark, stop the affected gate and deliver the working portions and exact commands the user can run locally. Continue on independent safe tasks only when they do not invalidate the frozen experiment.

## 13. First execution instruction

**Begin Phase 0 immediately.** Inspect the repo and toolchains, establish the project skeleton, and create `AGENTS.md` and `docs/progress.md`. Then implement Phase 1 (contract + shared test harness) and run its gate. Build the TypeScript baseline next and do not start Rust until Phase 2 and Phase 3 gates are satisfied. Prioritize tested, incremental working code over writing plans forever. Treat the user-provided RustBucket concept and this master plan as source requirements, and document any intentional deviation.

---

## Official technical references to consult while implementing

- SQLite WAL: https://www.sqlite.org/wal.html
- SQLite PRAGMA and synchronous settings: https://www.sqlite.org/pragma.html
- SQLite checkpoint behavior: https://www.sqlite.org/c3ref/wal_checkpoint_v2.html
- Node worker threads: https://nodejs.org/api/worker_threads.html
- Node LTS schedule: https://nodejs.org/en/about/previous-releases
- k6 constant arrival rate: https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/
- k6 dropped iterations: https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/dropped-iterations/

**Final principle:** *The artifact is not a performance claim; it is an independently verifiable method for evaluating a migration.*

## Addendum: reusable migration product

The user's December 6–7, 2026 clarification authorizes extending RustBucket into
tooling for other teams' migrations. [MIGRATION_PRODUCT_PLAN.md](MIGRATION_PRODUCT_PLAN.md)
defines that additive scope and its gates. It does not amend the frozen service
contract, replace the historical experiment, or imply completed whole-app support.
