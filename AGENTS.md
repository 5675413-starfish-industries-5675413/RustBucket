# AGENTS.md — RustBucket

This repository implements a controlled TypeScript-to-Rust backend migration. Read `docs/CODEX_MASTER_PLAN.md` before making architecture, contract, benchmark, or lifecycle decisions. Follow that document's phased gates; do not silently deviate from it.

## Mission

Build a correct, resource-bounded SQLite log-ingestion API in TypeScript, freeze the baseline, reproduce the API in Rust, and measure the complete implementation stacks under controlled matched conditions. The result must be defensible even if Rust loses.

## Non-negotiable invariants

- Identical three-endpoint HTTP contract and exact stable error codes for both backends.
- `POST /v1/logs`: atomic per-request transaction; `201` only after commit.
- Duplicate event ID => entire POST batch `409`, with no partial commit.
- Unknown or invalid fields rejected consistently; byte-length limits use UTF-8 bytes, not JS string `.length`.
- Bounded global admission, bounded outstanding writes by **count and aggregate bytes**, and bounded reads; never an unbounded worker/channel backlog.
- Dedicated blocking writer and reader execution contexts on both sides; no blocking SQLite queries in Fastify's event loop or Axum/Tokio's async handlers.
- Same SQLite schema, indexes, WAL/FULL settings, cache, timeouts, connection count and transaction model.
- SQL values bound as parameters; no untrusted SQL concatenation.
- Both backends pass the **unchanged external shared test suite**, including crash/restart/interoperability checks.
- Never claim exactly-once delivery after timeout/disconnect; uncertain commit outcomes are explicitly ambiguous.
- No primary performance claims based on CI, uncalibrated load generation, unmatched machines, different storage settings or missing raw measurements.

## Execution order and gates

1. Inspect repository/toolchains; create/maintain `docs/progress.md`; pin dependencies.
2. Write and validate authoritative `spec/openapi.yaml`, behavior/errors, and shared SQLite schema.
3. Build independent, language-neutral black-box contract harness and deterministic fixtures.
4. Implement **TypeScript** production service, run tests, verify persistence, commit/tag frozen A baseline.
5. Implement and validate k6 workload, RSS/CPU sampler, DB verification and preliminary A measurement.
6. Implement **equivalent Rust** service; run same tests and TS→Rust→TS database interoperability test.
7. Run interleaved matched A/B trials and analyze raw results; verify all acknowledged events.
8. Optionally experiment with separately versioned Rust optimizations C; rerun all tests and compare B/C.
9. Finish reproducible documentation, CI, and evidence/claim audit.

Do not start the Rust implementation before A and measurement harness gates are green. If prerequisites are missing, describe blocker and executable next commands; do not fabricate a pass.

## Implementation preferences

- Node 26 LTS exact patch pinned; Fastify; `better-sqlite3` inside one writer Worker and one reader Worker.
- Rust stable pinned; Axum/Tokio; `rusqlite` inside one dedicated writer thread and one dedicated reader thread.
- SQLite WAL, `synchronous=FULL`, one transaction per POST, shared schema and settings.
- k6 arrival-rate load; seed and workload profile recorded; distinguish `dropped_iterations` from API rejections.
- Production-mode builds only for benchmark. Test-only synchronization/fault hooks excluded.
- Process RSS includes all worker threads; don't substitute V8 heap measures.
- Native SQLite versions/compile flags verified and any mismatches disclosed.
- Keep default listener bound to loopback. Do not add accounts, dashboards, distributed infrastructure, full-text search or cloud services.

## Development discipline

- Inspect before editing. Preserve user work. No force-push, destructive reset, push, or deploy without explicit permission.
- Make small changes; run relevant tests after each; inspect failures instead of weakening tests.
- Keep dependencies locked and versions recorded; no floating `latest` tags.
- Never invent measurements, test counts, CLI execution, benchmarks, source references, or Git hashes.
- Don't silently change the frozen contract to make Rust pass, or silently tune Rust before measuring equivalent A/B.
- Each phase must end with actual files, commands, results, evidence and next task in `docs/progress.md`.
- Keep README focused on actual behavior and reproduction. Keep raw results and personal/secret data out of Git.
- Document design decisions and benchmark confounders, especially SQLite single-writer behavior, filesystem durability caveats, and hardware-specific results.

## Response protocol

After a milestone state: `PHASE`, `STATUS`, `IMPLEMENTED`, `COMMANDS RUN`, `TEST RESULTS`, `ARTIFACTS/EVIDENCE`, `DEVIATIONS`, `NEXT`. A missing prerequisite is `BLOCKED`, not `PASS`. Prefer working, tested code to extensive unexecuted plans.
