# Verified progress

## Current state — December 7, 2026

**PHASE: G1 reusable command migration verification. STATUS: local PASS;
[PR #5](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/5) tracks GitHub adoption and correctness CI.** The user clarified that RustBucket should help
other teams migrate their own projects. The [additive product plan](MIGRATION_PRODUCT_PLAN.md)
records this scope, separate from the completed service experiment and H1 maintenance.

## Implemented

- `scripts/migrate.ts`: `record`, `check` and `audit` for external project commands.
- Strict project/scenario configuration, explicit behavior obligations and
  independent expected exit codes, stdout, stderr and regular-file contents.
- Isolated scenario directories; sequential process invocations verify persistence
  across restarts. Original/candidate runs never share state.
- Original source/executable drift rejection, frozen contract, candidate provenance,
  atomic retained evidence, offline verdict recomputation and no-overwrite outputs.
- Bounded command lifetime/output, SIGINT/SIGTERM cleanup, literal argv, restricted inherited environment,
  explicit failure for timeouts/signals/unsupported file effects.
- Standalone TypeScript/Rust text-statistics example, 20 tool tests, Make/CI entrypoints,
  exact usage/limits and a renewed pinned Rust-Anything architecture review.

This runner does not require RustBucket's log API or SQLite schema. The example
was authored here; it is not independently maintained third-party qualification.
No upstream implementation was copied or executed and no dependency was added.

## Commands and verified results

- `make doctor`: pinned toolchains present.
- Initial `npm run build` exposed TS7022 in a validation variable; an explicit
  `unknown` annotation fixed it. The first full-verification launch used the wrong
  working directory and failed before tests; the recorded repository-root run below passed.
- `make test-migration`: **20 passed**, including wrong programs, absent writes,
  source/contract drift, missing/tampered/resealed evidence, timeouts, overflow,
  signals, missing executables, unsafe paths, environment isolation and special filenames.
- `caffeinate -i make verify test-bench test-report demo migration-example MIGRATION_RUN=work/migration-v1/example-cancellation`:
  **375 checks passed** (292 Node, 11 Rust, 72 Python), builds/spec/schema/lint/format/
  Clippy, both unchanged 117-case service suites and TS→Rust→TS persistence demo.
  Six semantic mutants were rejected; A/M2 differential verification passed with
  193 requests per target, no mismatches or execution errors.
- The standalone example recorded six original invocations, checked six Rust
  invocations and passed offline audit. Its six declared behavior obligations are
  covered by five scenarios, including a two-process persistence sequence.
- A copied external project was compiled and invoked from outside the RustBucket
  checkout. Actual CLI record/check/audit exited 0. An intentionally incorrect
  UTF-16-length replacement failed three observations; check and audit exited 1.
  Original, replacement and failed-run evidence remain separate.
- Review identified missing parent-interruption cleanup. The corrected runner passed
  two signal regressions and a real readiness-handshaked SIGTERM test: CLI exit 1,
  retained failed report, and owned child confirmed reaped. The earlier 373-check
  run remains separate from final 375-check acceptance.
- Example Prettier and standalone Rust formatting checks passed; `git diff --check`
  passed. Exact files, hashes, commands and limits are in
  [the G1 gate](evidence/migration-cli-v1-gate.json).

## Preserved work and risks

H1 is merged at `cfdc291`; [H1 evidence](evidence/harness-h1-gate.json) and
[Linux CI](evidence/harness-h1-ci.json) retain its 355-check milestone.
Service code, schema, existing contract/harness/verification assertions,
dependencies, benchmark settings and both baseline tags remain unchanged.
The [final report](final-report.md) still applies only to the exploratory Mac A/B
experiment. M2 remains Rust package 0.1.2 and unbenchmarked.

G1 is a trusted-local-command verifier, not an OS sandbox, translator or full-app
migration product. File bytes are not semantic DB inspection. Declared source and
behavior inventories can omit dependencies or cases; hash integrity is not evidence
authentication. No HTTP adapter, bridge, desktop GUI conversion, production cutover,
Windows qualification or third-party application migration is claimed.
See [usage and limits](migration-toolkit-v1.md) and
[the upstream review](rust-anything-product-review.md).

Final exact-head/main CI and archive restoration are recorded in the external
G1 delivery manifest; PR #5 links the actual GitHub checks. No independent human
review is claimed.

**NEXT:** G2: extract a
configurable HTTP lifecycle/state adapter and make RustBucket one of its clients.
The original controlled Linux performance campaign independently remains blocked
on a prepared dedicated host; it does not block migration-tool development.
