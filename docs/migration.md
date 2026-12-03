# Equivalent implementation status

A is frozen at `baseline/typescript-v1`, commit
`041d5eaed0c1330e7dcde175afb576dc90ef49f0`. Phase 3 tooling/evidence is saved in
commit `3b1a657`. The final repository and both baseline tags were subsequently
published; see github-delivery.md. B-equivalent is frozen at
`baseline/rust-equivalent-v1`, commit
`8d3aa36d30137a3dde5ec7de3c352c96a36438ed`.

The Rust implementation replaces Fastify, JavaScript decoding and Node Workers
with Axum, an iterative duplicate-aware JSON decoder, and two dedicated native
SQLite threads. Tokio uses one async HTTP execution thread. Work remains bounded
by identical global, write-count, raw-body-byte and read-count limits. A storage
operation owns its permit independently of the client future; work can complete
after disconnect, and no exactly-once transport guarantee is introduced.

Unchanged: spec files, error catalog/messages, schema/indexes, body/field limits,
query order and filters, one transaction per POST, acknowledgement after commit,
connection count, WAL/FULL, page/cache settings, timeout, checkpoints, shutdown
budget and all 117 shared contract/failure tests. Check with:

```sh
git diff baseline/typescript-v1 --exit-code -- services/typescript spec storage tests/contract tests/harness package.json package-lock.json tsconfig.json .node-version
```

Both native SQLite bindings report version 3.54.1 and identical explicitly
verified runtime settings. Compile options differ, including THREADSAFE and
optional extensions/defaults. The exact differences are in
`docs/evidence/sqlite-comparison.json`; these are full-stack confounders, not
hidden tuning. No frozen TypeScript library was rebuilt/replaced to align flags.

The real I01 interoperability test starts TS, writes and stops; independently
inspects; starts Rust on that same DB, reads/rejects duplicate TS IDs/writes and
stops; independently inspects; restarts TS, reads both sets/rejects Rust IDs and
checks rollback; stops and verifies exact rows/integrity/schema again. It includes
Unicode/NUL, time ties, and the supported timestamp endpoints. Processes never
share the file concurrently during handoff. I02 verifies production Rust ignores
fault configuration; fault hooks are compiled only with the test feature into a
separate target directory.

Nine Rust unit tests, all 117 unchanged external tests, and both interop/isolation
tests pass locally. This establishes the tested behavior on macOS ARM64, not a
performance advantage, power-failure guarantee or Windows support. A subsequent
Linux correctness run also passed; see github-delivery.md.
The completed exploratory campaign used new interleaved frozen A/B trials; see
[final report](final-report.md). Earlier TypeScript-only runs remain preliminary
and were not pooled with the final comparison. No optimized C variant was run.

## M1 maintenance variant (Rust 0.1.1)

Branch `maintenance/chrono-replacement-v1` replaces only the calendar conversion
and formatting dependency with time 0.3.55. Strict lexical validation is unchanged.
The two changed conversion paths still use UTC integer milliseconds and emit
exactly three fractional digits. No schema, queue, transaction, worker, durability
or HTTP contract changed. This is dependency maintenance, not optimized C or a
new performance comparison. Published main and A/B baseline tags remain fixed.

The original 117-case external suite passed against M1; TS → M1 → TS and a direct
production B → M1 → B database handoff passed. A separate native test checks all
2,932,897 supported Gregorian dates against epoch-day arithmetic. Exact commands,
build/native metadata, audits and caveats are in maintenance-m1.md. Frozen B
evidence is never overwritten; the original benchmark runner rejects M1 as B.

## M2 maintenance variant (Rust 0.1.2)

M2 updates pin-project-lite to exactly 0.2.19 in the lockfile; service source is
unchanged from M1. Its fresh audit, native-library provenance, unchanged external
suites and B → M2 → B handoff are recorded in [M2 verification](maintenance-m2.md).
Current service builds and historical measurements are kept separate through the
[frozen comparison entrypoint](frozen-benchmark.md). No API/schema amendment or
new performance conclusion is introduced.
