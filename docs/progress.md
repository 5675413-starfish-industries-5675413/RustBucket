# Verified progress

## Current state — December 4, 2026

**PHASE: additional correctness verification. STATUS: local and Linux gates
PASS (350 checks).** M2 was merged through PR #2 at `37a9071`; both baseline tags remain
unchanged. The useful testing ideas from the pinned `rust-anything` review are
implemented independently, with no new dependency or imported source.

**IMPLEMENTED:** six synthetic semantic gate tests using copied compiled code
and unchanged contract assertions; deterministic raw-byte differential requests;
independent expected state and SQLite inspection across restarts; strict mismatch
grouping; hash-checked replay and full observation auditing; 15 tests of the new
tools. `make verify` and CI include these checks and preserve their artifacts.
The [verification guide](verification.md) records source attribution, commands,
families and limitations. No service, frozen test, contract, schema, lockfile,
benchmark guard or historical evidence was changed.

**COMMANDS RUN / TEST RESULTS:** `caffeinate -i make verify test-bench test-report
demo` passed **350 checks** (267 Node, 11 Rust, 72 Python) in final acceptance, production builds,
spec/schema/lint/format/Clippy and API/restart demo, plus all six intentional
mutant rejections and the default two-target differential run. A separate
three-way A/B/M2 run with seeds `123,98765`, three rounds, passed **193 corpus
HTTP requests and 14 database checkpoints per target**, ending with 119 exact
persisted rows. Replaying its saved corpus passed identically. Offline audits
verified all **621 observations** in each of the three-target runs.

**ARTIFACTS/EVIDENCE:** [verification gate](evidence/verification-v1-gate.json)
lists exact changed files, command lines and hashes. Raw reports, ledgers,
synthetic mutant copies and TAP logs live in ignored `work/verification` and
the external delivery archive; they are not benchmark records.

**DEVIATIONS / RISKS:** the correctness runner records the host native addon
separately from A's portable tagged manifest and explicitly checks A's source
and configuration against the tag. The initial review mistakenly conflated the
portable manifest with expanded Mac reproduction evidence; that interpretation
was corrected. Original benchmark hash gates remain intact.
The semantic detector was tightened so an unrelated test's assertion cannot
mask a timeout in the intended test. Full local verification was repeated after
these changes. The explicit source guard has a real-clone regression: edited
source is refused before any process starts. Its first test command failed on
a quoting error in the test driver; that error was fixed and the failed log
retained. This is bounded sequential input variation and targeted mutation
testing, not exhaustive fuzzing or concurrency proof. No new performance claim.

The initial [implementation CI runs](evidence/verification-v1-ci.json) passed
349 checks. Both subsequent Linux runs at `5d784aa` passed **350 checks**,
including the final source guard and fifteenth tool test. Downloaded Linux
observations passed offline audit. [PR #3](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/3)
tracks adoption; final documentation-head/main checks and restored delivery
archives are recorded externally to avoid recursive evidence commits. CodeRabbit
skipped review; its status is not treated as independent code-review approval.

Two later full Mac attempts failed in unchanged F09 cleanup with `kill EPERM`.
The direct F09 recheck, exact npm 117-case Rust suite, and diagnostic Make run
passed; no leftover test process was found. Final uninstrumented full acceptance
then passed 350 checks. The underlying intermittent signal
error is not established as fixed. Failed logs and diagnostic commands are
retained; no assertion, deadline or production source was changed to bypass it.

**NEXT:** controlled Linux performance collection remains blocked on a dedicated
prepared host; none has been provided. Preserve these correctness gates and the
Mac signal-failure evidence during future maintenance. No deployment or new
performance claim is part of this delivery.

## M2 gate — December 3, 2026

**M2 maintenance and frozen-build reproduction: local and Linux gates PASS.**
Implementation commit `0af7351122233a16c1c1e563074cf94f4d170c9f` contains the verified
changes. Publication/adoption is tracked by [PR #2](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/2).
PR #1 was independently merged at its older M1 head while this work was underway;
that merge (`b73481d`) was preserved, and M2 was submitted as a follow-up.
Frozen tags A `041d5ea` and B `8d3aa36` are unchanged. No deployment or new
performance campaign occurred. Phases 0–5 and 7 remain complete within the
exploratory Mac scope; optional optimization C was skipped. [The final report](final-report.md)
remains authoritative for performance. Maintenance is not optimized C.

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

## Linux verification and publication

Actual [implementation CI](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/47226064573)
passed **335 checks**, production builds, spec/lint/format/Clippy, the three-stage
persistence demo and offline campaign validation on Ubuntu 24.04 x86_64. Counts
were checked from the downloaded log. [CI evidence](evidence/maintenance-m2-ci.json)
records the exact head, job, commands and log hashes. The follow-through updates
`docs/progress.md`, `docs/maintenance-m2.md`, `docs/dependencies.md`,
`docs/future-work.md`, `docs/linux-host-preparation.md` and that new CI record.
No source or test changed after local verification. CodeRabbit skipped review;
its status is not treated as an independent code review. The agent reviewed the
changed code, source invariants and reproduction evidence.

The final PR head must pass its own checks before merge; live checks and merge
state are linked through PR #2. The external maintenance delivery manifest retains
final head/main CI results and Git references without creating a recursive chain
of commits just to record each documentation commit's CI.

## Next and limitations

The remaining planned experiment is controlled Linux performance collection.
The user confirmed **no prepared Linux host is available**, so that work is
blocked on the host. [Host preparation](linux-host-preparation.md) describes the
required environment and reviewed build provenance. Frozen binary hashes
intentionally reject unmatched builds; CI correctness is not Linux benchmark
evidence. No infrastructure was provisioned or deployed.

Current service commands build M2; `bench-frozen-*` reproduces A/B from the fixed
comparison commit. M2 remains unbenchmarked; no performance claims transfer from
B to M2. Future measurements need their own declared comparison and protocol.
