# Verified progress

## Current state — December 10, 2026

**PHASE: G2 reusable HTTP and state verification. STATUS: local and Linux correctness PASS.**
[PR #6](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/6) tracks
adoption; exact final-head/main checks and archive restoration are recorded in the
external G2 delivery manifest. G1 is merged
via [PR #5](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/5)
at `1534ccfe9fb4555264b5bd6feefbaaec49987876`; its restored source/history/evidence
packages remain preserved. The [product plan](MIGRATION_PRODUCT_PLAN.md) governs
this additive scope; the original service experiment and frozen baselines remain intact.

## Implemented

- `scripts/migrate-http.ts`: configurable `record`, `check` and offline `audit`.
- Owned local HTTP process lifecycle, arbitrary JSON-line readiness/probe contract,
  literal argv, explicit project/state cwd and environment, bounded output and deadlines.
- Exact request bytes, JSON or byte response expectations, selected headers,
  redirects observed without following, graceful/forced restart sequences.
- Fresh state per scenario/implementation, optional preparation and independent
  inspection only after confirmed shutdown; failed raw inspector results retained.
- Frozen original contract/source fingerprints, independent adapter/runtime identity,
  candidate provenance, ordered raw evidence and offline verdict recomputation.
- RustBucket as a configured client, with a read-only Python SQLite inspector;
  Make/CI entrypoints and [usage/limits](migration-http-v1.md).

No upstream code was copied and no dependency was added. The runner knows no
RustBucket endpoint or schema. Its examples are repository-authored, not an
independently maintained application's migration qualification.

## Commands and verified results

- `caffeinate -i make verify test-bench test-report demo migration-example migration-http-example MIGRATION_RUN=work/migration-http-v1/cli-reviewed MIGRATION_HTTP_RUN=work/migration-http-v1/example-reviewed`:
  **397 checks passed** (314 Node, 11 Rust, 72 Python), including 42 migration tests
  (20 G1 and 22 HTTP), builds/spec/schema/lint/format/Clippy, both unchanged 117-case
  service suites and the TS→Rust→TS persistence demo.
- Six semantic mutants were rejected. Existing differential verification passed:
  193 requests per target, no mismatches or execution errors.
- Real HTTP example: **22 observations and five independent database inspections
  per target**, exact rows/metadata, duplicate-batch rollback, invalid inputs,
  graceful/forced restart and fresh-state reset. Offline audit passed.
- G1 regression example: six original and six Rust command observations; audit passed.
- `caffeinate -i python3 work/migration-http-v1/external-controls.py`: invocation
  from an external project directory; record/check/audit exited 0. A replacement
  acknowledging a write without persisting it failed independent inspection;
  check and audit both exited 1. A real SIGTERM after a request handshake produced
  CLI exit 1, retained failed evidence and a confirmed reaped child.
- Linux push CI on implementation commit `92ed0eb65f067988d90c92895a45b70a4a4c3ca1`
  passed the same **397 checks**: [run 48693518233](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/48693518233).
  Its downloaded log was counted independently.
- `git diff --check` passed. Exact files, code/raw-evidence hashes, preserved paths,
  counts and failures are in [the G2 gate](evidence/migration-http-v1-gate.json).

## Failures and review corrections retained

Initial TypeScript return/narrowing errors were fixed. The first real adapter
attempt failed before server startup because the assumed SQLite native addon path
was absent; it now inventories the actual locked loader and packaged addons.
The next attempt exposed the service's project-relative configuration lookup;
explicit server cwd now remains separate from scenario state. Neither required a
service modification. Both failed reports remain retained.

An initial passing test run had an unexplained 421,764 ms first case. That log is
retained and makes no performance claim. Subsequent keep-awake checks completed.
A December 8 execution attempt did not run because automatic approval review hit
its usage limit; the December 10 normal authorized retry succeeded.

Review added rejection of contradictory process diagnostics, strict negative-zero
JSON handling, retention of failed raw inspector/probe evidence, and independent
offline checks of inspector/preparer/runtime identity. The earlier 394-check run
is preserved separately from final 397-check acceptance.

## Preserved work and remaining risks

Service code, schema, existing contract/harness/verification assertions, dependencies,
benchmark settings and both baseline tags are unchanged. The [final report](final-report.md)
still applies only to the exploratory Mac A/B experiment; Rust M2 remains unbenchmarked.
The controlled Linux performance campaign still needs a prepared dedicated host.
Correctness CI is not that benchmark campaign.

The toolkit executes trusted local commands, not an OS sandbox. Declared sources,
scenarios and inspectors may omit behavior or dependencies. Checksums do not
prove authorship. HTTP/1 loopback sequences do not establish full application,
concurrency, in-flight crash, power-loss, desktop UI or production-cutover coverage.
No automatic translator, N-API bridge, TLS/WebSocket adapter or Windows support is claimed.

Exact GitHub heads/checks and archive restoration belong in the external G2
delivery manifest. CodeRabbit skipped automatic review; no independent human
review is claimed.

**NEXT:** G3 migration assessment and agent handoff: dependency/entry-point evidence, unsupported boundaries, explicit decisions,
resumable tasks and verified build/test commands. G4 reversible adoption and G5
third-party application qualification/distribution remain after that.
