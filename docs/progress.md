# Verified progress

## Current state — December 6, 2026

**PHASE: H1 process-harness maintenance. STATUS: local and Linux acceptance
PASS (355 checks).** The service implementation and exploratory Mac
comparison remain complete. M2 is still Rust package 0.1.2 and unbenchmarked.
Both baseline tags are unchanged. [PR #3](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/3)
delivered the additional verification tooling at main `df3fb7d`.

## Implemented and cause

The intermittent F09 cleanup `kill EPERM` is reproduced and explained. The sixth
unchanged diagnostic F09 run failed while the owned Rust process was a zombie;
Node had not yet observed its exit. The trace then recorded exit/close code 0.
A deterministic regression confirms Darwin's process-group signal returns EPERM
in this state, consistent with the cited XNU implementation.

H1 changes only the test process helper and adds five lifecycle regressions plus
an isolated fixture. On Darwin, `stop()` may defer an initial EPERM until actual
closure within the existing deadline. It preserves the real exit code and
throws the original error if closure is not confirmed. Unrelated errors remain
errors. Cleanup retains the scratch directory if the child is still live.
No HTTP/persistence/crash assertion, deadline, service source, dependency, schema,
resource limit, baseline tag or benchmark setting was relaxed or changed.

The [H1 analysis](harness-maintenance-h1.md) explains native observations, the
strict error handling, the regression cases and the distinction between corrected
current tooling and the untouched historical comparison checkout.

## Commands and results

- `make doctor`: pinned toolchains present, all reported checks passed.
- Bounded diagnostic F09 driver: first five attempts passed; attempt 6 failed and
  stopped collection. At both failed signals, `ps` reported the owned child as Z;
  Node subsequently reported actual exit code 0. Raw trace and failing log retained.
- Clean build plus new regressions on the original helper: **4 failures / 1 pass**.
  An isolated final control with the identical compiled 12-case test module and
  original helper confirmed eight passes/four failures. The failures cover
  zero/nonzero zombie exits, cleanup, and premature scratch
  deletion after a denied signal. These expected reds are not successful runs.
- `make test-harness` after correction: **12 passed**, including all seven
  original checks. The first regression build needed explicit callback types.
  A separate test-file layout initially overlapped fixtures with H03's existing
  leak assertion; new cases were placed sequentially in that same file instead
  of changing the assertion. Both initial failures remain recorded.
- `caffeinate -i make verify test-bench test-report demo`: **355 passed**
  (272 Node, 11 Rust, 72 Python), builds/spec/schema/lint/format/Clippy, both
  unchanged 117-case service suites and API/restart/persistence demo. Six deliberate
  semantic mutants were detected; default A/M2 differential verification passed.

- Predeclared no-retry F09 repetitions: **100 Rust + 20 TypeScript passed**. Each
  run retained the frozen graceful-drain, 201-response, exact persisted-row and
  integrity assertions. These are correctness repetitions, not benchmarks.

- One bounded 30-run traced Rust follow-up passed all runs. It observed the
  real EPERM race once after the correction; the helper then returned actual
  exit code 0 and F09 completed its unchanged persistence assertions.

Exact changed files, commands, provenance and raw-artifact hashes are in
[the H1 gate](evidence/harness-h1-gate.json). Raw logs and synthetic traces remain
outside Git. Prior failures and benchmark records are not rewritten or promoted.

## Prior milestones and remaining work

The [final report](final-report.md) remains authoritative for the exploratory
Mac comparison. [M2](maintenance-m2.md) and [frozen reproduction](frozen-benchmark.md)
record service maintenance and isolated A/B builds. The
[verification guide](verification.md) and [verification evidence](evidence/verification-v1-ci.json)
record the seeded differential/replay tooling and its earlier 350-check gate.

Both actual [Linux implementation runs](evidence/harness-h1-ci.json) at
`8b92a06` passed 355 checks, all five lifecycle regressions, the persistence demo
and offline campaign validation. The native zombie probes also passed on Linux.
[PR #4](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/4)
tracks adoption. Final documentation-head/main checks and restored delivery
archives are recorded externally. CodeRabbit skipped review; no independent
human review is claimed.

**NEXT:** the remaining original-plan experiment is controlled Linux x86_64 performance
collection, blocked on a prepared dedicated host. No host has been supplied,
infrastructure provisioned, service deployed or new performance claim made.
