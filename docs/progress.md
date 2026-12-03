# Verified progress

## Current state — December 3, 2026

**M2 maintenance and frozen-build reproduction: local gate PASS; remote CI and
main adoption pending.** This candidate is on `maintenance/chrono-replacement-v1`,
following published M1 checkpoint `f13de50`. Main remains `a9fe4b0`; frozen tags
A `041d5ea` and B `8d3aa36` are unchanged. No deployment or new performance campaign
occurred. Phases 0–5 and 7 remain complete within the authorized exploratory Mac
scope; optional optimization C was skipped. [The final report](final-report.md)
remains authoritative for performance results. Maintenance is not optimized C.

## Implemented

Rust package 0.1.2 updates pin-project-lite 0.2.17 to 0.2.19, following the upstream
yank. The only Cargo.lock changes from M1 are that package and RustBucket's own
version. Service source, schema, HTTP contract, shared external tests, TypeScript,
benchmark runners/settings and prior evidence remain unchanged. The provenance
recorder recognizes M1 and M2 and still refuses to overwrite existing evidence.

`make bench-frozen-*` creates and verifies an independent clone pinned to the
reviewed comparison commit a9fe4b0. It runs the original build/measurement gates,
checks both baseline tags and source cleanliness, propagates failures, and
preserves the current checkout. No binary-hash bypass or protocol change exists.
See [frozen reproduction](frozen-benchmark.md) and [M2](maintenance-m2.md).

## Commands and results

- `cargo update -p pin-project-lite --precise 0.2.19`, then package-version update
  and `cargo check`: only the two intended lock entries changed. An initial
  `cargo check --locked` correctly failed on the stale local package-version
  entry; it was synchronized before final locked verification.
- `caffeinate -i make verify test-bench test-report demo`: **335 checks passed**
  (252 Node, 11 Rust, 72 Python), including both unchanged 117-case external
  suites and eight new real-clone isolation/refusal tests. Builds, OpenAPI/schema,
  lint/format/Clippy and TS → M2 → TS API/restart/persistence demo passed.
- `node dist/scripts/record-maintenance.js docs/evidence/maintenance-m2-runtime.json`
  and `python3 scripts/dependency-inventory.py`: separate source/binary/native
  provenance and 67 third-party Cargo packages. Both worker SQLite metadata
  records exactly match frozen B.
- `cargo-audit audit --json --db work/rustsec-advisory-db`: exit 0, **zero
  vulnerabilities and zero warnings**, with no suppression. Database revision
  and lockfile hash are recorded. The prior M1 yanked warning remains historical.
- `node work/maintenance-m2-handoff.mjs`: production B → M2 → B passed boundary
  dates, Unicode/NUL, duplicate rollback and exact five-row persistence.
- `make bench-frozen-prepare bench-frozen-setup`, then
  `caffeinate -i make bench-frozen-build`: fresh independent dependencies/builds
  reproduced both original tagged build hashes on the verified Mac.
- `caffeinate -i make bench-frozen-smoke VARIANT=typescript RUN_ID=m2-reproduction-ts-001 PAIR=m2check`
  and the Rust equivalent with `VARIANT=rust RUN_ID=m2-reproduction-rust-001`:
  both valid, **240 acknowledged rows independently matched per run**. Original
  pair analysis passed input-sequence/configuration/persistence checks. These
  are smoke-only tooling checks, not performance results for A/B or M2.
- `make bench-frozen-plan CAMPAIGN_ID=m2-plan-only`: offline campaign plan passed;
  no full campaign launched. The original guards remain authoritative.

Exact changed files, commands, initial failure, log hashes, reproduced build
hashes and smoke manifests are in [the M2 gate](evidence/maintenance-m2-gate.json).
Raw logs and the independent handoff driver are retained outside Git. Historical
[M1 evidence](maintenance-m1.md) and [publication](github-delivery.md) remain intact.

## Next and limitations

Publish this verified candidate to PR #1, check actual Linux CI and review before
main adoption. Then service commands may build M2 while `bench-frozen-*` continues
to reproduce A/B from the fixed comparison commit. M2 remains unbenchmarked; no
claims are transferred from B to M2.

The user confirmed **no prepared Linux host is available**. Controlled performance
collection remains blocked on that prerequisite. [Host preparation](linux-host-preparation.md)
describes the required environment and reviewed build provenance. The current
frozen binary hashes intentionally reject unmatched builds; CI correctness is
not Linux benchmark evidence. No infrastructure was provisioned or deployed.
