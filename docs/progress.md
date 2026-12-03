# Verified progress

## Current state — November 29, 2026

**M1 correctness: local and published Linux CI PASS; adoption remains pending.**
The completed A/B implementation and exploratory Mac comparison remain published
on main at `a9fe4b0`. This working branch is `maintenance/chrono-replacement-v1`.
The frozen tags remain A `041d5ea` and B `8d3aa36`; neither moved. The API/schema,
shared test assertions, TypeScript service, benchmark code and historical evidence
remain unchanged. No service deployment or new performance campaign occurred.

Phases 0–5 and 7 remain complete within their documented scope; optional C was
skipped. Original implementation CI passed 325 checks on Linux. Historical
[publication progress](https://github.com/5675413-starfish-industries-5675413/RustBucket/blob/a9fe4b08215db3b34df6fa135993efa65f9d403b/docs/progress.md)
and [final A/B report](final-report.md) remain authoritative for those results.
M1 is maintenance, not optimized C or a new performance result.

## Implemented M1

Rust package 0.1.1 replaces chrono 0.4.45 with exactly time 0.3.55 (`std` only).
The original strict UTC lexer remains; checked date/time constructors and exact
millisecond formatting replace chrono conversion/formatting. No SQLite, queue,
worker, lifecycle, transaction or HTTP behavior is intentionally changed.

Added two native compatibility tests, a separate provenance recorder and separate
M1 audit/runtime/dependency records. See [maintenance-m1.md](maintenance-m1.md).
The recorder refuses existing output files, preserving the frozen B evidence.

## Commands and verified results

- `cargo check`: exit 0; only the intended dependency graph/version changed.
  Chrono/num-traits/autocfg removed; time/time-core/deranged/num-conv/powerfmt added.
  All 62 retained third-party package records stayed identical.
- `cargo test --locked --test calendar_compatibility`: two tests passed; the
  exhaustive test checks all 2,932,897 supported dates at midnight/end-of-day,
  impossible month ends and exact epoch arithmetic. Fractions/invalid forms are
  also checked. These are assertions inside two tests, not millions of tests.
- `caffeinate -i make verify test-bench test-report demo`: **327 checks passed**,
  production/test builds, OpenAPI/schema, lint/format/Clippy and TS → M1 → TS
  real API/restart/independent SQLite demo passed. Both unchanged 117-case external
  suites include crash, admission, worker-failure and shutdown tests.
- `node dist/scripts/record-maintenance.js docs/evidence/maintenance-m1-runtime.json`:
  release and source hashes recorded separately; both worker SQLite metadata
  records exactly match frozen B. M1's executable hash differs, as expected.
- `cargo-audit audit --json --db work/rustsec-advisory-db`: exit 0, **zero reported
  vulnerabilities and zero informational warnings**. Version 0.23.0; database and
  lock hashes recorded. Inventory: 67 Cargo dependency packages versus B's 65.
- Additional production B → M1 → B handoff passed exact boundary timestamps,
  Unicode/NUL, rollback and five persisted rows. The first ad-hoc driver failed
  before the POST because it passed an object to a string-body harness API. Correcting
  the driver to use the existing serializer resolved it; failed log retained.
- The unmodified benchmark runner rejects M1 as frozen B before any build or
  measurement. No acceptance threshold or external expected response was weakened.

Exact files, commands, log hashes, package changes and remaining risks are in
[maintenance-m1-gate.json](evidence/maintenance-m1-gate.json). Full raw verification
logs and the additional handoff driver are delivered outside Git under outputs.

## Publication and fresh audit — December 3

Implementation commit `5ba2799ed0e1b1324fdc7fa11b2b5d190bab4fc9` is published on
the maintenance branch. Actual [Linux CI](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/46327901499)
passed **327 checks** (252 Node, 11 Rust, 64 Python), builds/spec/lint/format/Clippy,
the three-stage persistence demo and offline campaign validation. Its decoded log
and run metadata are hashed in [maintenance-m1-ci.json](evidence/maintenance-m1-ci.json).
No service or test changes were needed for the remote pass.

The December 3 audit reports **zero vulnerabilities and one yanked-package warning**
for inherited `pin-project-lite 0.2.17`. The November 29 zero-warning scan remains
historical evidence. Upstream marks 0.2.17 yanked for macro-check bugs fixed in
0.2.19; applicability is not established by the audit. The fresh exact result,
upstream source, and triage are in [the dated audit](evidence/maintenance-m1-audit-2026-12-03.json).
No warning was suppressed or frozen dependency changed.

Handoff files changed: `docs/progress.md`, `docs/maintenance-m1.md`,
`docs/dependencies.md`, `docs/future-work.md`, and the two new CI/audit JSON records.
Commands: `gh run view 46327901499 --json status,conclusion,headSha,event,url,createdAt,updatedAt`,
workflow-job log retrieval, `cargo-audit audit --json --db work/rustsec-advisory-db`,
and JSON/log-count/hash validation. The crates.io metadata API returned HTTP 403;
the primary upstream changelog was retrieved. No new full local suite was run for
these documentation/evidence changes; the recorded implementation results apply.

## Next

Keep the maintenance PR in draft until the new yanked dependency is addressed in
a separately verified revision and main adoption has an explicit way to reproduce
the frozen B checkout. Keep main and baseline tags untouched. The maintenance
variant must never silently replace B in the primary benchmark pipeline.

The user confirmed **no prepared Linux host is available**. Controlled Linux
performance collection is blocked on that external prerequisite, not on a test
failure. [Linux host preparation](linux-host-preparation.md) lists the required
setup and preflight evidence. No machine was provisioned or performance measured.
