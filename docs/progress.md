# Verified progress

## G6.21 — Automated repository planning, 2027-01-02 UTC

**Passed locally on macOS arm64.** The private 0.16.0 CLI adds
[sequence planning and native rehearsal](migration-sequence-v1.md).
The [gate evidence](evidence/migration-sequence-v1-gate.json) records the
files relative to `87fa40d`, commands, counts, package pins, limitations
and retained failures. No push, publication, deployment or history change.

The planner replays a live scope, groups component cycles, ranks candidates
by review effort and orders dependency waves. Each candidate unit has a
deduplicated verification order covering all downstream components. Original,
replacement and restoration stages reference the scoped commands and test
hints. Missing checks remain explicit. Planning never executes project code.

| Input | Sources | Components | Units | Waves | Exports | Missing check sets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TypeDoc | 638 | 17 | 17 | 3 | 2 | 9 |
| SQL Formatter | 170 | 17 | 17 | 9 | 2 | 0 |
| Constructed tree | 1,200 | 4 | 3 | 3 | 0 | 0 |

All three inventories matched G6.20. Installed and checkout replay agreed
and the Python verifier independently reconciled the graphs, commands,
consumer coverage and reverse order. The two TypeDoc exports share four
affected components. SQL Formatter's two exports share eleven. The 501-file
split cycle in the constructed tree became one review and rollback unit.
These results establish static planning only. Test filenames do not prove
coverage, and priority does not measure production value.

**Native rehearsal.** Two real addons built from a purpose-built application
passed 238 differential cases each. Both dispatched in the second wave.
Original, wave and restored outputs matched. An output mismatch, an unexercised
native path and a damaged second binding all failed as expected. Each
rehearsal verified restoration. Unknown edits are preserved as conflicts.
Only a disposable application copy is patched. No live service or persistent
data rollback is implied.

**Checks.** The full suite passed 580 Node, 78 Python and 11 Rust checks.
Both backends matched on 193 requests each. Fresh regular and offline installs
passed, including JSON Server and its 10,206 native comparisons. A clean
source copy passed 47 focused checks and reproduced both npm archives.
The offline kit passed its independent pilot and 16 negative checks.

Two earlier full runs timed out in the existing saturation test. The first
cross-layout audit exposed a launcher digest discrepancy. Both layouts now
hash the same npm launcher bytes and fresh installation tests exercise
checkout replay. Two release attempts timed out during calibration, including
a recorded host sleep. Final runs used temporary sleep prevention. No check
or deadline was relaxed. Regenerate scopes with the current tool version.

**Next** review the local patch and run hosted CI after authorization.
Dedicated Linux production qualification still requires prepared hardware,
representative workloads, consent and cost inputs.


## G6.20 — PR #13 review, 2027-01-02 UTC

The [review branch](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/13)
passed both Ubuntu runs at `d1f9c96` with 659 checks each. Review reproduced
a discrepancy in `qualification/cli/verify-scope.py`. An unexpected empty
directory failed CLI replay but passed the independent verifier. The verifier
now checks the two-level layout, file types and size limits before hashing
artifacts. It also propagates traversal errors and uses set membership in
large project directories.

The regression in `qualification/cli/repository.test.mjs` failed before the
fix and passed afterward. It checks both output levels and linked evidence.
`make test-migration-cli test-migration-pilot` passed 38 checks.
`python3 qualification/cli/verify-scope.py PROJECT OUT PIN` reproduced the
original verification output byte for byte for TypeDoc, SQL Formatter and
the constructed large tree. `git diff --check` passed. Only the verifier,
its test and this log changed during review. The original gate records the
pre-review test count. The package and its pins are unchanged.

**Next** verify both hosted runs on the corrected commit before merging.

## G6.20 — Large repository assessment, 2027-01-01 UTC

**Passed locally on macOS arm64.** Private 0.15.0 adds
[`rustbucket scope` and pinned replay](migration-repository-v1.md).
Based on `206cc9d`. The [gate record](evidence/migration-repository-v1-gate.json)
lists all 27 changed files, commands, tool versions, digests, limits and
project results. No Git history change, public release or deployment.

The repository scan shares the existing scope-aware parser. It measures
individual source costs, follows literal dependencies, groups cycles, and
records imports, consumers and blocked links across bounded components.
The original discovery and G3 limits remain in force. Each selected source
has exactly one owner. Missing commands leave a reviewable draft.

| Project | Sources | Components | Import sites | Cross-component links | Automatic G3 audits |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeDoc 0.28.20 | 638 | 17 | 1,465 | 126 | 8 |
| SQL Formatter 15.10.1 | 170 | 17 | 788 | 216 | 17 |
| Constructed large tree | 1,200 | 4 | 1,200 | 4 | 4 |

**Coverage.** All three installed CLI runs passed pinned replay and separate
Python reconciliation of the source inventory, ownership, budgets, recorded
links and blocked decisions. All 29 generated G3 reports passed individual
audit. TypeDoc exceeded the old inventory and aggregate parser budgets.
Both of its cycles stayed intact, including one spanning 148 sources.
Seven additional TypeDoc component assessments passed with explicitly
reviewed root checks, test entry points or the library entry for ambient
declarations. Two example components covering 12 files have no upstream test
script. They retain static analysis and drafts. Four TypeDoc files require
manual translation screening. No application scripts ran in the scope studies.
The constructed 19,260,000-byte tree split a 501-file cycle explicitly.

**Verification.** `make verify test-bench test-report test-migration-scope`
passed 570 Node, 78 Python and 11 Rust checks. The services matched on
193 requests per backend. `make migration-release` passed fresh regular
and offline installs, JSON Server tests, 10,206 native comparisons and
rollback. `make migration-pilot` passed 238 differential cases, 129 saved
outputs, rollback and 16 negative checks. The initial clean npm pack was
blocked from writing its cache. A fresh offline retry with cache access
passed 37 targeted checks and reproduced both npm archives and the pilot
ZIP exactly. The original G6.19 release records remain intact.

**Next** review the local patch and run hosted CI after authorization.
For a migration, inspect component entry points, unresolved imports and
affected tests before any handoff. The controlled production study still
requires dedicated hardware, consent, representative workloads and real
cost inputs.

## G6.19 — Private offline pilot, 2027-01-01 UTC

**Passed locally on macOS arm64. G6.18 remains blocked.** Based on
`4c9f888` after PR #11, the [pilot guide](../qualification/pilot/README.md)
covers discovery, a disposable native migration and read-only replay.
The [gate record](evidence/migration-pilot-v1-gate.json) lists all 12
changed files, commands, digests, results and exclusions. No service,
contract, existing test, benchmark, dependency lock or published package changed.

**Release and installation.** Two release attempts timed out during
calibration and a power probe. Kept both logs under local `work/g619`.
A fresh `caffeinate -i make migration-release MIGRATION_PACKAGE=work/g619/qualified`
passed unchanged. Both archives matched the reviewed private 0.14.0
checksums. JSON Server passed 127 official and two nested tests on each
side, 10,206 native comparisons, rejected enablement and rollback.

The kit adds the 20 locked Rust crates to the offline npm distribution.
It checks each registry archive against Cargo.lock, compares vendored files
and records both omitted Windows test DLLs. A fresh consumer built the addon
with offline package managers, empty package caches and existing compilers.
For the trim fixture, 238 differential cases passed. All 20 measured fixed
Rust launches used native code. Independent Python checks verified 129
persisted outputs, dispatch, test results, the binary digest and restored
source. All 12 negative cases were rejected. The recommendation kept the
original. This exercise verifies installation and rollback only.

**Project checks.** Static onboarding of pristine SQL Formatter inspected
170 sources and left 190 findings blocked. One package hint was unresolved.
TypeDoc exceeded the full-tree discovery limit. Its 191-source library
draft lacked commands, and one file could not be screened for translation.
A larger explicit assessment hit the AST limit. A narrower assessment of
the utility component, IncludePlugin, build inputs and 46 test files passed
audit with 73 files, 294 imports and 338 blocked findings. The check commands
were recorded without execution. Replaying G6.16 reports kept the originals
for all three jobs and rejected six altered pins.

**Verification.** `make verify test-bench test-report test-migration-scope`
passed 556 Node, 78 Python and 11 Rust checks. Both backends handled 193
differential requests each with zero mismatches or execution errors. A clean
source copy passed `make test-migration-pilot` and `make migration-pilot`
using the verified release inputs. The archive and receipt matched byte
for byte. A workspace launcher ran successfully from the Mac home directory.
Native binary digests and timings vary between runs. No OS network isolation
or dedicated hardware performance claim follows from these checks.

**GitHub review.** [PR #12](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/12)
at `b88f156` passed 645 checks in each of the push and PR workflows. On a
disposable trial copy, the read-only audit accepted edits to generated Rust,
a training trace and an adaptive validation trace. The follow-up changes
`qualification/pilot/pilot.mjs`, `qualification/pilot/check.py`, this log and
the gate record. It verifies all 13 binding inputs against the pinned manifest
and all 64 fixed and adaptive traces against the pinned workflow evidence.

`make test-migration-pilot` passed 14 checks. With `CARGO_NET_OFFLINE=true`,
`make migration-pilot MIGRATION_PACKAGE=work/g619/qualified MIGRATION_PILOT=work/g619/review/kit`
passed the native trial with 129 outputs and rejected all 16 negative cases,
including the three reproduced failures and an unexpected trace. The updated
archive and manifest pins are in the gate record under `review`. Original
receipts remain historical. [PR checks](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/12/checks)
track the final revision.

**Next** keep controlled qualification separate from hosted correctness.
The controlled study still needs a dedicated Linux x86_64 machine, approved
workload mapping, consent, 7–90 days of representative observations,
reviewed prices and independent output verification. No production capture,
public npm release or deployment occurred here.

## G6.18 — Controlled application qualification, 2027-01-01 UTC

**Partial. Preparation and rehearsal passed. The production gate is blocked.**
Base `8b4ca7c`. Added a [Linux setup and study guide](migration-production-v1.md),
a read-only host check, two locked application preparations, an approval-bound
capture wrapper, cost sensitivity analysis and independent Python replay.
The [gate record](evidence/migration-production-v1-gate.json) lists all changed
files, commands, receipt hashes, exclusions and measured results.

`make verify test-bench test-report test-migration-scope` passed 547 Node,
72 Python and 11 Rust checks. A fresh source copy passed the 10 new gate
tests separately. The service comparison had no mismatches or execution
errors across 193 requests per backend. The frozen services, tests,
benchmark and distributed toolkit remain unchanged.

**Mac rehearsal only.** The shell preflight reported AC, while the study
process and both application receipts reported battery. Darwin arm64 also
lacks the required Linux CPU governor and temperature readings. Controlled
setup and study entry both refused this host. The production wrapper rejected
the rehearsal pin without opening a window.

The unchanged SQL Formatter and TypeDoc suites passed at original, patched
and restored stages with 5,922 and 1,059 successes per stage respectively.
Python checked 390 timed launches, 26 warmups, two observation launches,
three rollback jobs and 4,087 persisted output files. The constructed
TypeDoc repair job alone qualified a Rust route on timing. Its validation
medians were 2,494.09 ms original, 693.66 ms optimized JS and 560.77 ms
fixed Rust. The example prices imply 236,212,182 launches to recover the
incremental cost over JS. Six rehearsal invocations cannot support a volume
or net savings projection. All four scenarios retained all three originals.

**GitHub review.** [PR #11](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/11)
opened with the 19 files in the local gate record at `ffb4f94`. Its initial
[push](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/53073795530)
and [PR](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/53073846445)
runs each passed 630 checks. Review found that the Python audit could accept
a synthetic production report without checking the original approval.
The follow-up changes `qualification/production/audit.py`, `gate.test.mjs`
and `replay.sh` in that directory, `docs/migration-production-v1.md` and this
log. Production audits now require a separately pinned plan. Concurrent
replays use private temporary files. `make test-migration-production` passed
11 tests including the reproduced failure. Two concurrent executions of
`bash qualification/production/replay.sh "$ROOT" "$STUDY"` verified both
applications and retained the original routes in every scenario.
[PR checks](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/11/checks)
track the final revision.

**Next** reserve a dedicated Linux x86_64 host with usable AC and CPU
telemetry. Review the host fingerprint and workload match before collection.
Project-specific prices, mapping and consent, a complete 7–90 day window
and independent output review remain outstanding. No production capture,
pilot, publication or deployment occurred in G6.18.

## G6.17 — Developer onboarding and release readiness, December 31, 2026

**Local release checks passed.** Private
0.14.0 provides the [unified CLI](migration-cli-v1.md), ten compatible
commands, project initialization, a drift-checked assessment and Markdown
or JSON decision reports. Generated check commands require review. Static
discovery, planning and reporting do not run application code.

[Application results](migration-cli-results-v1.md) cover SQL Formatter,
TypeDoc's library and JSON Server. SQL Formatter and JSON Server passed
assessment audits. The full TypeDoc tree exceeded the existing inventory
limit. Its library identified two patterns and one uninspected file.
Missing commands prevented planning. G6.16 evidence replay retained the
originals in all three jobs and rejected six invalid pins per installer.

`make verify test-bench test-report test-migration-scope` passed 537 Node,
72 Python and 11 Rust checks including nine new CLI tests. The
`make migration-release` checks exercised fresh installations and JSON
Server rollback. The offline package installed with an empty cache. A
clean source copy received the local patch over the checked GitHub base.
The [gate record](evidence/migration-onboarding-v1-gate.json) catalogs exact
file changes, commands, artifact hashes and packaging fixes.

### GitHub integration and CI maintenance

[PR #10](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/10)
contains the 244-file toolkit change at `1516e98` on top of `c052b7f`.
Both the initial [push](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/53063479133)
and [pull request](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/53063527837)
passed 620 checks each on Linux x64. Each run produced the same standard
and offline package hashes as the Mac build. The local gate record captures
the earlier pre-publication state.

GitHub warned about four actions targeting Node 20. The follow-up changes
`.github/workflows/ci.yml` and this log. Resolved the stable releases with
`gh api`, checked the pinned action.yml files for Node 24, and compared
the parsed workflow against the previous revision with Ruby YAML.
Only action references changed. The application still uses Node 26.13.1.
`git diff --check` passed. The [PR checks](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/10/checks)
track verification of the updated workflow.

**Next** keep production qualification separate from the CI gate. It still
requires a dedicated Linux host, reviewed costs and an approved workload
observation window. No npm publication or deployment is part of this PR.

## G6.16 — Workload qualification and migration economics, December 31, 2026

**Local implementation and rehearsal passed. Controlled production
qualification remains blocked.** The [private 0.13.0 workflow](migration-economics-v1.md)
adds explicit opt-in, bounded SQLite counters, a dedicated-host preflight,
per-trial monitoring and a cost gate with pinned offline decision replay.
The [gate record](evidence/migration-economics-v1-gate.json) contains exact
files relative to G6.15, commands, test counts, pins and delivery hashes.

The [new results](migration-economics-results-v1.md) retain the originals
for all three jobs. Windowed Rust passed the timing gate only for constructed
TypeDoc repair. Under the illustrative one-year costs it would take
248,221,887 runs to cover incremental cost versus optimized JS. The six
opted-in rehearsal commands did not authorize any volume projection or
production recommendation. No user activity was sampled.

Both applications passed unchanged tests and rollback. Independent live and
portable replay checked 390 timed launches, 896 environment readings,
4,087 qualification outputs and 43 additional files from wrapped commands.
Twenty-one invalid reports or pins were rejected. Twelve concurrent CLI
writers completed. A separate injected counter failure preserved child
success, produced the side effect once and blocked closing that window.

`make verify test-bench test-report test-migration-scope` passed 528 Node,
72 Python and 11 Rust checks. `make migration-qualification
MIGRATION_PACKAGE=work/g616/release` passed in a new consumer. The installed
CLI also replayed both real application receipts, profiles and economic
reports. The sibling `outputs` directory contains the private package,
cumulative source ZIP and replayable evidence. No Git history changes,
push, deployment or public release.

**Next** qualify on an available dedicated Linux x86_64 target with checked
power, CPU governor, load and thermal readings. Obtain consent and a reviewed
mapping for a representative 7–90 day workload window. Replace example costs
with actual project rates. This Mac failed controlled preflight and both
exploratory applications recorded battery power. The original SQLite Linux
campaign is a separate outstanding gate.


## G6.15 — Automatic strategy selection and qualification, December 31, 2026

**Passed locally for exploratory use.** Private toolkit 0.12.0 adds
[qualification and offline replay](migration-strategy-v1.md) for trusted
Node CLI adapters. It locks a training choice before validation and
returns to the original when validation fails. Added a TypeDoc-style
dedent kernel and three trim operations with reversible TypeScript patches.

[Application results](migration-strategy-results-v1.md) support keeping
TypeScript for TypeDoc includes and SQL Formatter. Only the constructed
TypeDoc anchor-repair stress case qualified for an opt-in fixed Rust pilot.
Held-out medians were 543.77 ms for fixed, 676.99 ms for optimized JS and
2,458.73 ms for original. Both runs recorded battery power on the local Mac.
The 1,000-launch horizon is an assumption. No production performance claim.

Independent live and portable checks reproduced three decisions, 390 timed
launches, 26 warmups, two observations and three rollback launches. They
verified 4,087 persisted outputs and checked 912 upstream file hashes.
At each stage 1,059 TypeDoc tests and 5,922 SQL Formatter tests passed.
Eleven report or pin mutations and three portable artifact mutations were
rejected. Injected post-patch failure restored the original source.

`make verify test-bench test-report test-migration-scope` passed 516 Node,
72 Python and 11 Rust checks. Seven generated bindings passed formatting,
Clippy and 1,363 differential cases. `make migration-qualification
MIGRATION_PACKAGE=work/g615/release` passed in a new consumer. The installed
CLI regenerated byte-identical source bundles and replayed both profiles
and all strategy decisions. The [gate](evidence/migration-strategy-v1-gate.json)
records the file delta from G6.14, commands, hashes, checks and limitations.
The private package and G6.15 changes, candidates and evidence ZIPs are
in the sibling `outputs` directory. No history change, push or release.

**Next** qualify real opt-in project traces with observed job frequencies
and controlled target hosts. Compare the full adoption cost against the
optimized JS alternative before any rollout. The original controlled Linux
service campaign still needs a prepared host.


## G6.14 — Workload-aware launches and application validation, December 30, 2026

**Passed locally with one pilot recommendation.** The private 0.11.0
[planner](migration-workload-v1.md) checks calibration and optional
observation pins before startup. Unqualified work keeps the original
command. Dense scoring can accumulate work across 32 recent batches.
Sparse shapes reset the window. Eight invalid pin or observation checks
were rejected. An unavailable addon returned 64 verified JS results.

[Application evidence](migration-workload-results-v1.md) covers six jobs
across TypeDoc and SQL Formatter. Only bulk TypeDoc link repair passed the
Rust pilot gate. Its planned median was 473.03 ms, compared with 594.56 ms
for one-row JS and 466.22 ms for the fixed heuristic. Four jobs avoided
preloads across all 80 timed planned launches. Mixed input failed against
optimized JS. Retain TypeScript outside the bulk pilot.

The final campaign has 600 timed launches, 30 warmups and six rollback
checks. Independent live and portable replay verified 6,148 persisted
files and 912 upstream source or archive files. Both applications passed
their upstream suites with the pinned patch and again after restoration
(1,059 TypeDoc, four pending, 5,922 SQL Formatter, one pending, 63
snapshots). A pnpm prepare hook reformatted the first SQL patch. Rollback
correctly refused it. We verified the difference, added source integrity
checks, preserved the excluded measurements and reran all SQL blocks.

All 591 repository checks passed (508 Node, 72 Python, 11 Rust).
A fresh installation verified the private package and reproduced both
bundles and plans. The [gate record](evidence/migration-workload-v1-gate.json)
lists changed files, commands, digests, results and exceptions.
No commit, tag change, publication, push or deployment.

Next, validate the fixed route and recent-batch policy on representative
third-party document sets including the cost of profiling. Keep the
original command for unqualified and one-off jobs.


## G6.13 — Adaptive activation and SQL Formatter, December 30, 2026

**Passed locally. Keep SQL Formatter on TypeScript.** The private 0.10.0
package adds [calibration and offline audit](migration-adaptive-v1.md),
per-batch and per-input routing, Unicode whitespace normalization and
line-feed detection. Held-out SQL gaps vetoed a size-only threshold.
The TypeDoc scorer qualified at 1,638,400 cells per batch in the
component experiment. This does not change the earlier CLI claims.

[Results and reproduction](migration-adaptive-results-v1.md) cover the
balanced 320 timed runs, 16 warmups, four rollback outputs and excluded
pilot. Each of four upstream stages passed 5,922 tests and 63 snapshots
with one upstream skip. Python independently checked 219 upstream files,
340 persisted outputs and 216 calibration pairs. All 584 repository
checks passed (501 Node, 72 Python and 11 Rust). The fresh npm install
exercised calibration, audit and rollback, and regenerated both candidate
bundles byte for byte. The [gate](evidence/migration-adaptive-v1-gate.json)
lists the exact changes, commands, evidence hashes, caveats and controls.

Next, compare adaptive and fixed scoring on representative TypeDoc jobs
with short and mixed batches, including preload overhead. Keep adoption
opt-in. No Git history change, publication, deployment or push.


## G6.12 — Batch translation and lazy loading, December 30, 2026

**Passed locally with a workload-specific benefit.** The private 0.9.0
package adds [inspection and batch generation](migration-batch-v1.md) for
bounded numeric map pipelines, ordered sums and a recognized weighted
edit-distance loop. It selects an outer caller when multiple scores share
one query. Each export can defer loading its own addon. The
[gate record](evidence/migration-batch-v1-gate.json) lists the exact file
delta from G6.11, commands, evidence pins, failures and assumptions.

On [TypeDoc 0.28.20](migration-batch-results-v1.md), 400 timed launches
followed 20 warmups. Automatic routing qualified only on the synthetic
96-missing-anchor job. Its median was 507.9 ms against 749.4 ms for
optimized JS and 3,776.0 ms for original TypeScript. It won 20/20 comparisons
against each. Per-job native calls fell from 47,136 to 768. Clean builds,
one bad anchor and a mistyped option failed the benefit gate. Keep TypeScript
as the default. Next, measure real broken-link frequency and document sizes
before deciding whether a narrowly scoped pilot is warranted.

Each upstream suite run passed 1,059 tests, with four inherited pending
and no failures. The patched suite made 46 native dispatches covering 2,555
names. All 48 test sources matched their baseline digest. Four cold CLI
checks passed. Independent verification covered 318 persisted render trees,
4,452 files and 693 restored source files. Fifty additional routing checks
covered Unicode, oversized data, iterator consumption and live disable.
Eight source mutations and eight evidence changes were rejected.

`make verify test-bench test-report test-migration-scope` passed 494 Node,
72 Python and 11 Rust checks. All three generated crates passed formatting
and release Clippy. `make migration-qualification MIGRATION_PACKAGE=work/g612/release`
verified installation, numeric batching, isolated missing-addon fallback,
rollback and prior package behavior. The installed generator reproduced
the measured candidate bundles. Numeric performance is unqualified.
Local Mac battery measurements do not establish controlled Linux performance.
No commit, push, deployment or public release occurred.

## G6.11 — Generated candidates and application qualification, December 30, 2026

**Passed locally. Keep TypeScript in TypeDoc.** The private 0.8.0 toolkit
adds [rustbucket-implement](migration-implementation-v1.md). It recognizes
a bounded string-replacement subset, emits Rust, contracts, deterministic
tests and reversible diffs, verifies the original module against a release
addon and requires matching digests before applying edits. Native routing is
opt-in. The [gate record](evidence/migration-implementation-v1-gate.json)
lists the exact changes relative to G6.10, commands, pins and failed pilots.

The [application study](migration-implementation-results-v1.md) compared
original TypeDoc 0.28.20, the patch with hooks off, two generated Rust
replacements and the previous scorer. Both generated functions passed
1,515 differential cases in total. All four upstream suite executions
had 1,059 passes, four inherited pending cases and zero failures. All 48
test files matched their pinned digest. The independent checker re-read
16,748 output files and verified all 693 upstream source files after rollback.

The 144 timed launches followed 12 warmups. Three additional cold rollback
checks passed. Generated Rust took 5.6%, 5.2% and 7.3% longer at paired
medians on the API, include and typo jobs respectively. The previous scorer
took 8.7% longer on the typo job. This exploratory battery-powered macOS
study does not establish Linux performance. No production rollout or Git
history change occurred. Next, evaluate a coarser boundary only with
representative demand and measure whole-process costs before adoption.

`make verify test-bench test-report test-migration-scope` passed 488 Node,
72 Python and 11 Rust checks. Both generated crates passed release Clippy
and formatting. The private package test exercised a third generated export
with 651 differential cases. Thirteen evidence and candidate mutations
were rejected. A stale original failed verification. Removing a native addon
from an isolated copy still allowed exact source restoration.

## G6.10 — End-to-end orchestration and larger application, December 30, 2026

**Passed locally on macOS arm64.** The [workflow guide](migration-orchestration-v1.md)
describes the private 0.7.0 package and its new `rustbucket-migrate` command.
The [gate record](evidence/migration-orchestration-v1-gate.json) lists the exact
file delta from the G6.9 delivery, commands, hashes, limitations and audit pins.
Both independently staged TypeDoc 0.28.20 runs completed discovery, profiling,
reviewed binding generation, comparison, temporary adoption and restoration.
No production switch, publication, Git history change or frozen service change.

- Scanned 191 library files and found 343 functions. 35 files were outside
  parser coverage. The focused workload had two eligible candidates. The
  reviewed batch adapter over TypeDoc's weighted edit distance ranked first
  ahead of HTML escaping. Workload frequencies were synthetic.
- Ran the unchanged upstream suite at baseline, with the addon enabled and
  after restoring and rebuilding TypeScript. Each stage in both studies had
  1,059 passes, four inherited pending tests and zero failures. Each stage
  also checked 816 ordered suggestion cases, the CLI's misspelled option and
  persisted documentation. Each adoption observed 54 upstream test batches,
  four CLI batches and 632 probe batches. A bad activation stayed on TypeScript.
  Live disable and reactivation worked. Restored applications had zero native calls.
- The first study hashed 46 TypeScript tests online. The installed repeat
  pinned all 48 including TSX. An independent archive comparison verified
  all 693 original source files after each rollback. The first long-path socket
  error and the pilot CLI count mismatch are documented in the gate record.
- `make verify test-bench test-report test-migration-scope` passed 479 Node,
  72 Python and 11 Rust checks. Release Clippy passed with warnings denied.
  `make migration-qualification MIGRATION_PACKAGE=work/g610/package` verified
  the fresh nine-command package and the existing JSON Server migration.
  Both studies passed independent profile and decision recalculation.
  Eight evidence mutations were rejected on a separate copy.

| Study | Workload | Original ms/job | Optimized JS | Rust 64 | Paired Rust / optimized | Rust wins |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Checkout | Options | 0.965 | 0.056 | 0.051 | 0.888 | 11/12 |
| Checkout | Exports | 1.241 | 0.084 | 0.056 | 0.669 | 12/12 |
| Installed | Options | 0.990 | 0.063 | 0.055 | 0.873 | 10/12 |
| Installed | Exports | 1.261 | 0.090 | 0.059 | 0.657 | 12/12 |

Each study used six strategies and 12 matched blocks on battery power with
uncontrolled thermals. Both selected `pilot-rust` at width 64. The incremental
savings over the optimized control were only microseconds per query. Keep
TypeScript as default. The next decision requires representative whole-CLI
workloads including startup, successful builds, invalid-option frequency and
addon loading costs. The controlled Linux service study remains separate.

## G6.9 — Automated opportunity discovery, December 30, 2026

**Passed locally.** The [opportunity guide](migration-opportunity-v1.md)
covers static scanning, trusted V8 profiles, call counts, local calibration,
generated plans and the link to G6.8. The private 0.6.0 tarball adds
`rustbucket-opportunities`. The [gate record](evidence/migration-opportunity-v1-gate.json)
lists the exact 29 changed files relative to G6.8, commands, failed attempts,
evidence hashes and pins. There are 120 cumulative pending files. No commit,
push, deployment, public npm release or change to the frozen services.

- Unlabeled profiles ranked the readings export and the JSON Server filter
  adapter first. Both produced drafts without assuming any expected answer.
  Reviewed fixtures unlocked generated plans. The [paired results](migration-opportunity-results-v1.md)
  support retaining TypeScript for readings and optimizing the TypeScript filter.
  The two comparisons used 96 fresh launches and 49,920 timed jobs.
- `caffeinate -i make migration-qualification MIGRATION_PACKAGE=work/g69/package`
  installed all eight commands and exercised an additional 72-launch linked
  comparison. The JSON Server gate retained 127 original and two nested cases,
  10,206 differential comparisons and rollback. The CLI rejected an attempt
  to attach the fresh comparison to a different profile of the same function.
- `caffeinate -i make verify test-bench test-report test-migration-scope`
  passed 554 checks, 471 Node including 13 new tests, 72 Python and 11 Rust.
  No skips. Node and independent Python audits passed for all five profiles
  and all three linked comparisons extracted from the separate archive
  `../outputs/RustBucket-G6.9-evidence.zip`. Remote CI was not run.
- Rejected a relative staging path in development and fixed canonicalization.
  A first host calibration timed out during a long clock gap. Excluded it,
  retained diagnostics and ran fresh series with unchanged criteria and
  idle sleep inhibition. Exploratory M4 Pro on battery, 54% to 53%.
  CPU sampling estimates and numeric echo costs cannot predict real speedup.
- Next, evaluate a larger independent application with several competing
  eligible functions and representative input distributions before using
  ranks to allocate migration work. No production routing change is justified.

## G6.8 — Generalized migration decisions, December 29–30, 2026

**Passed locally.** The [decision CLI](migration-decision-v1.md) ships in
the private 0.5.0 tarball. It compares synchronous jobs with independent
expected values, optional optimized TypeScript, generated native bindings,
per-call and batch strategies and matched TypeScript wrappers. The
[gate record](evidence/migration-decision-v1-gate.json) lists all 29 files
changed since G6.7, commands, checksums, results, rejected attempts and
limitations. There are 106 cumulative pending files.

- `make verify test-bench test-report test-migration-scope` passed 541 checks
  (458 Node including 24 decision tests, 11 Rust, 72 Python), zero skips.
  `make migration-qualification MIGRATION_PACKAGE=work/g68/package` built
  and installed all seven CLI commands in a new consumer. The readings
  screen and audit passed there, as did the existing 127 official and two
  nested JSON Server cases per route, 10,206 comparisons and rollback.
  Four additional native negative controls rejected broken candidates in
  both the checkout and fresh installation. Remote CI was not run.
- `make migration-decision MIGRATION_DECISION_PLAN=work/g68/binding/plan.json MIGRATION_DECISION=work/g68/native-final`
  ran 72 fresh processes. The [worked results](migration-decision-results-v1.md)
  show that batching helped relative to per-call Rust while direct TypeScript
  remained faster. Investigate JSON preparation. The optimized TS variant
  missed the 10% threshold on one primary workload.
- `make migration-decision MIGRATION_DECISION_PLAN=work/g68/filter/plan.json MIGRATION_DECISION=work/g68/filter-final`
  ran 24 processes on pinned JSON Server filters. Optimized TypeScript won
  12/12 pairs for each query. The two delivery series measured 49,920 jobs.
  Offline Node audit and independent Python recalculation passed on both
  and the installed consumer run after extraction. Raw measurements remain
  outside Git in `../outputs/RustBucket-G6.8-evidence.zip`.
- An earlier 63-launch partial series was rejected on a stage probe. Absent
  stages now use explicit nulls. The two accepted comparisons ran on one
  Mac on battery, 60% to 59%, with no thermal control. No changes to the
  service, application routing, upstream repositories or Git history.
  No push, deployment or public release.
- Next, profile input preparation with representative readings. Validate
  the optimized filters at the host application boundary before rollout.

## G6.7 — LosslessCut performance decision, December 29, 2026

**Exploratory comparison complete. Keep TypeScript.** In the accepted series
Rust won 5/12 pairs for each recorded workload. Paired median time increased
0.53% for meeting video and 0.74% for speech. Neither met the 10% reduction
and 10/12 wins required for further adoption. Dense audio was +0.52%.
The current integrated Rust path took 27.57× as long on the 4,096-line replay.
The [report](migration-electron-performance-v1.md) gives the scope, resource
results, limitations, plot and reproduction steps.

- The [gate record](evidence/migration-electron-performance-v1-gate.json)
  enumerates all 17 changed files relative to the prior delivery, exact
  commands, accepted hashes, metrics and excluded attempts. There are 91
  pending files across milestones. No commit, push or deployment.
- Re-audited G6.6, built a separate signed benchmark copy, passed 167
  original tests per route and checked the same native addon. Ran
  `node qualification/electron/performance/run.mjs collect work/g67/adoption work/g67/diagnostic work/g67/media`
  after a separate pilot. All 24 fresh launches, 216 timed media jobs,
  72 warm-ups, 24 post-disable jobs and 72 timed replays verified.
  Zero interruptions or skips in the accepted run. Ten failed earlier
  attempts remain excluded, including terminations and startup timeouts.
- `make verify test-bench test-report test-migration-scope migration-binding-example MIGRATION_BINDING=work/g67/regression`
  passed 500 checks. The new protocol tests passed separately (17).
  `make test-electron-performance migration-electron-profile-audit MIGRATION_ELECTRON_PROFILE=work/g67/extracted`
  passed on extracted evidence, including eight disk audit checks and a
  separate Python recomputation. The protocol tests now join `make verify`.
  The raw archive is outside Git in `../outputs/RustBucket-G6.7-evidence.zip`.
- One M4 Pro on battery (67% to 66%), hidden renderer, warm jobs, uncontrolled
  thermals. No claim about other platforms, UI responsiveness or service results.
  Keep Rust opt-in. Next, profile long-file application workloads before
  investing in a batched parser. Requalify any changed boundary.

## G6.6 — independent Electron migration, December 29, 2026

**Passed locally on macOS arm64.** The [LosslessCut guide](migration-electron-v1.md)
describes the component, opt-in, package and rollback. The [gate record](evidence/migration-electron-v1-gate.json)
lists 20 files changed in this phase, 78 pending files across G6.1–G6.6,
commands, hashes, limitations and remaining work. No Git history change,
push, upstream edit, registry publication or deployment. G6.5 distribution
files match the earlier source snapshot. This workflow is in the checkout.

- Selected LosslessCut 3.70.3 at `89a3d70d40ef6deaae8b7e72c283917b2289374e`.
  Rust parses the two FFmpeg detector formats, validates intervals and
  computes offset and midpoint segments with per-job state. Electron still
  handles process lifecycle, callbacks and UI. TypeScript owns calls until
  explicit opt-in and five verified activation cases.
- `make migration-electron MIGRATION_ELECTRON=work/g66-final` ran on a fresh
  archive with the original immutable Yarn lock. All 167 Vitest tests passed
  in each of four stages. All 19 test files, snapshots and fixtures stayed
  unchanged. After restoring the original main source, all 400 upstream
  files matched the reference. Type checking, both app builds and Clippy
  passed. The direct comparator checked 4,100 transitions and rejected a
  wrong expectation.
- A first signed package changed the addon's digest. Its safe TypeScript
  fallback is retained in `work/g66/stale.log`. The final run signs the copy
  before embedding its pin, verifies the final bytes, and checks both app
  signatures. A fresh ZIP extraction and separate missing-addon package
  produced identical segments and progress across 32 real FFmpeg scans. The
  Rust run recorded 112 calls and zero skipped values. Live rollback, restart
  and missing-addon recovery returned to TypeScript with no additional
  native calls. The isolated media fixture was unchanged.
- `make migration-electron-audit MIGRATION_ELECTRON=work/g66-final` passed
  and detected all five altered claims. The first audit test's symlinked
  evidence directory confused absolute Vitest paths. The corrected audit
  resolves the app directory before comparing the test inventory.
- `make verify test-bench test-report test-migration-scope migration-binding-example MIGRATION_BINDING=work/g66/regression`
  passed 500 repository checks (417 Node, 11 Rust, 72 Python). The 193
  differential requests per service matched. Six negative controls were
  detected. The Oxc cross-check matched 30 references across 16 files.
- Local ad-hoc signing only. No notarization, cross-platform verification,
  speed claim or automatic desktop conversion. Next compare the full
  interval jobs under a separate controlled workload before recommending
  adoption. Keep TypeScript as default. Linux qualification remains pending.

## G6.5 — native package distribution, December 29, 2026

**Passed locally on macOS arm64, Darwin 25. Linux verification pending.**
[Installation guide](migration-native-v1.md) and [gate record](evidence/migration-native-v1-gate.json)
cover the commands, hashes and exact 26 files changed since G6.4. There are
63 pending files across G6.1–G6.5 relative to `c052b7f`. The service code,
root dependency lock, shared verification suite and G5 application remain
unchanged. No commit, push, publication, deployment or remote CI run.

- Toolkit 0.4.0 adds `rustbucket-bind pack` and `verify`. The wrapper and
  target companion are separate, private archives. Verification requires a
  trusted receipt digest and checks the current runtime and both tarballs.
  Each wrapper pins its companion. Generate fresh output with the same
  toolkit version. The source package itself still contains no binary.
- The first CPU simulation using npm's `--cpu` flag installed successfully
  and failed the negative control in `work/g65/probe.log`. We instead packed
  a separate fixture with incompatible CPU metadata. The real host rejected
  it with EBADPLATFORM. The corrected probe is in `work/g65/probe2.log`.
- `make verify test-bench test-report test-migration-scope migration-binding-example MIGRATION_BINDING=work/g65/verified`
  passed 417 Node, 11 Rust and 72 Python tests. Both services matched on
  193 requests each. Six gate failures were detected as intended. Oxc matched
  30 references. The generated bindings retained 256 comparisons plus four
  nested round trips, invalid input checks and no replay on native errors.
- The offline npm consumer had no Rust tools on PATH. It type-checked the
  installed wrapper with the checkout's compiler and passed initial install,
  restoration and locked reinstall. Nine fallback scenarios stayed on
  TypeScript with zero native loads. Both archives and the receipt failed
  verification after separate changes. Packaging rejected target, binary
  digest and embedded identity mismatches, plus an existing destination.
- `make migration-qualification MIGRATION_PACKAGE=work/g65/toolkit` ran both
  the installed package tests and JSON Server qualification. All 33 upstream
  files stayed unchanged. Both implementations passed 127 official and two
  nested tests, with 10,206 direct comparisons, 14 observations each and all
  three writes retained after rollback. The packaged walkthrough passed.
  The separate comparison and report audit in `work/g65/replay` are regression
  checks only. Concurrent activity precludes new performance claims.
- A clean source copy passed 34 focused tests and produced a byte-identical
  toolkit tarball from offline dependencies. Native binary hashes differ
  between builds. The local sample ZIP passed independent receipt verification
  and offline installation after extraction. The scoped wrapper and addon
  are intended for this example and runtime only.
- No Linux host was supplied. Docker Desktop's local socket was unavailable
  inside and outside the sandbox. The Ubuntu workflow includes the new
  checks. Next run the same gate on Linux x64 with glibc and record its
  independent target evidence. G6.6 is a separate Electron qualification.
  No broad platform, signing or application-conversion claim.

## G6.4 — typed Node bindings, December 28, 2026

**Passed locally on macOS arm64.** The private 0.3.0 package adds
`rustbucket-bind describe|generate|check`. The [guide](migration-binding-v1.md)
covers supported data types and ownership. The [gate record](evidence/migration-binding-v1-gate.json)
lists the 32 files changed since G6.3, all 56 pending files relative to
`c052b7f`, exact verification commands, tool versions, results and hashes.
No change to service code, frozen tests, schema, root manifests or Git history.

- `make verify test-bench test-report test-migration-scope migration-binding-example MIGRATION_BINDING=work/g64/verified`
  passed 407 Node, 11 Rust and 72 Python checks. These include 24 generator
  tests. Both services matched on 193 requests each, all six negative controls
  were detected and Oxc agreed on 30 references in 16 files.
- Two generated Neon addons exercised strict TypeScript declarations, 256
  comparisons plus four nested value round trips, 15 rejected inputs, three
  artifact checks and an intentionally wrong Rust result. A Rust error and
  non-finite result both disabled the native path without replay. Explicit
  rollback restored TypeScript.
- Clippy initially rejected camel case in Rust. The generator maps fields
  to snake case and rejects collisions. The initial installed walkthrough
  imported a TypeScript file inside node_modules, which Node rejected. The
  corrected example copies it into the consumer. See `work/g64/one-clippy.log`
  and `work/g64/doc-test.log`. Earlier tarballs are superseded.
- `make migration-qualification MIGRATION_PACKAGE=work/g64/final` installed
  all six commands in an empty consumer and tested the packaged examples with
  the checkout's locked compiler. The installed walkthrough passed separately.
  JSON Server retained 33 original files, with 127 official and two nested
  checks per implementation, 10,206 direct comparisons, 14 HTTP observations
  per target and verified rollback of ownership with all three writes retained.
- A clean offline copy rebuilt both addons, passed the 24 focused tests and
  produced the identical 0.3.0 npm tarball. Generated source identities matched.
  Native binary hashes differed. The package ships source and builds explicitly.
- `make migration-compare migration-profile-audit` in `work/g64/final-replay`
  verified the additional TypeScript and batched Rust variants, including
  persisted state and rollback. The audited decision remains retain TypeScript.
  Treat this as regression evidence only. No new speed claim.
- These are synchronous value functions with developer-written Rust logic.
  Fixtures cannot guarantee behavior on every input or recover a process
  crash. No remote CI, publication or deployment. Next is G6.5, local
  platform-specific packaging with wrong-target and missing-binary tests,
  followed by Linux verification when available. G6.6 remains an independent
  Electron application qualification.

## G6.3 — project discovery and scope resolution, December 28, 2026

**Local gate passed.** [Reproduction and limits](migration-scope.md) and the
[phase record](evidence/migration-scope-v1-gate.json) cover 24 files touched in
G6.3, the 36-file combined working tree from G6.1–G6.3, commands and hashes.
The local toolkit is now 0.2.0. No commit, publication or remote CI run.

- Installed CLI and checkout removed exactly two false positives for local
  fetch and require on line 4. The real line 6 fetch and coverage warning
  remained. Oxc 0.165.1 and the TypeScript scope adapter matched all 30
  independently marked references across 16 files after correcting handling
  of erased imports and for-of declarations. Oxc is a separate development
  check. The consumer uses the existing parser with scope-manager 8.79.0.
- Discovery on the original JSON Server archive found 16 source/test files,
  a package manifest, a pnpm lockfile and src/bin.ts. With emitted lib/bin.js
  present, both candidates were reported for review. Both toolkit versions
  produced identical G5 inventory, 45 imports and 41 findings.
- An initial root dependency change tripped the frozen lockfile gate in
  `work/g63-lab/full.log`. Restored the original root manifests byte-for-byte
  and isolated toolkit dependencies under distribution. The first sandboxed
  pack also failed on npm cache permissions. The final installation and
  socket tests ran with access enabled. Earlier trial builds are superseded.
- `make verify test-bench test-report test-migration-scope` passed 466 checks
  (383 Node, 11 Rust, 72 Python), differential verification of 193 requests
  per service and all six negative controls. A separate clean source copy
  passed the offline locked harness build, eight focused tests and discovery.
- `make migration-qualification MIGRATION_PACKAGE=work/g63-isolated` passed a
  fresh 0.2.0 install, CLI discovery and audit, upstream tests, 10,206
  comparisons, HTTP verification, fallback and rollback. A compatibility
  replay in `work/g63-isolated-replay` qualified both G6.2 candidates and
  audited its report. Use these fresh live gates with this engine. The
  earlier timing evidence remains historical. Concurrent verification makes
  the replay unsuitable for new performance conclusions.
- Limits include explicit inventory review, indirect aliases and bundler
  resolution. No Linux or Windows execution in this phase. Next is G6.4,
  a reusable typed binding workflow with bidirectional conversion fixtures,
  explicit unsupported shapes and rollback before any recommendation to
  replace a component.

## G6.2 — batched filtering comparison, December 28, 2026

**Local correctness passed. Retain TypeScript for this workload.** The
[comparison guide](migration-performance-v1.md) covers setup and measurement.
The [gate record](evidence/migration-performance-v1-gate.json) lists all 17
changed files, commands, hashes, test counts, metrics and limitations. This is
a checkout-only extension from `c052b7f`. The package, original application,
G5 reference, frozen service implementations and protocol are unchanged.

- Each new variant passed the same 129 upstream tests with matching names,
  10,206 predicate comparisons, 110 size and identity cases, 14 HTTP
  observations, fallback and rollback. Restored records held values 31, 32,
  33 after three PATCH requests per variant. The two live gate audits passed.
- Ran `make migration-compare MIGRATION_CONSUMER="$CONSUMER" MIGRATION_PROFILE=work/g62-verified`
  then `make migration-profile-audit MIGRATION_PROFILE=work/g62-verified`.
  All 1,600 timed scans matched. The four nonempty queries used three native
  batches per scan versus 10,000 individual calls in G5. Median paired batch
  time ratios were 0.38–0.70× the original TS and 4.29–7.02× the planned TS.
  The latter also had lower p95 on every nonempty query. Empty queries shared
  a JS shortcut. A separate Python calculation reproduced all 20 medians,
  20 p95s and 15 paired batch ratios. The portable evidence ZIP audited from
  an extracted copy and a modified trial was rejected.
- Kept failed runs under `work/g62-a` (sandbox denied upstream port check)
  and `work/g62-b` (early candidate TS file changed the upstream compiler's
  output layout). Used local socket access and staged the plan only after
  recording the original build. `work/g62-c` passed an earlier comparison
  before per-query batch counts and lazy text normalization were added.
  Use only `work/g62-verified` for the final four-way results.
- `make verify test-bench test-report` passed 458 checks (375 Node, 11 Rust,
  72 Python), 193 requests per service with zero mismatches and six detected
  mutants. The staged Rust crate passed locked offline Clippy with warnings
  denied. CI YAML parsed locally. Remote CI has not run for these changes.
  Profile data stays outside Git. All timings are exploratory Mac arm64
  synchronous measurements. No end-to-end or Linux performance claim.
- **Next — G6.3.** Test scope-aware discovery against shadowed require and
  fetch plus a true global fetch. Compare the existing analyzer with Oxc
  before changing dependencies. Retain unresolved and coverage warnings.

## G6.1 — exploratory filtering profile, passed

Starting at `c052b7f`, added `qualification/performance/{measure,protocol,protocol.test,run}.mjs`, Makefile targets and this log. No service, G5 or package changes.
Using the pinned Node 26.13.1 and the retained G5 fresh installation as
`CONSUMER`, ran `make test-migration-performance` (9/9 including seven
negative controls, formatting passed) and
`make migration-profile migration-profile-audit MIGRATION_CONSUMER="$CONSUMER" MIGRATION_PROFILE=work/g61-verified`.
The installed gate audited before and after the run. The offline report audit
passed with raw SHA-256 `0100a898df092daf505ccc1c7723428314656656d6ba0eb78c2aae14d003ee99`.
An earlier collection in `work/g61-first` also audited successfully.
Eight alternating pairs, five queries and 800 timed scans matched the
independent ordered-ID oracle and original object references. Native median
paired time ratios were 12.96, 4.69, 6.21, 6.27 and 6.05 for empty, equality,
range, text and nested filters. Separate untimed diagnostic runs from
`$CONSUMER/evidence/app` used `node --cpu-prof --cpu-prof-dir="$REPO/work/g61-verified" --cpu-prof-name="$v.cpuprofile" "$REPO/qualification/performance/measure.mjs" "$v"` for original and native.
723 of 757 native process CPU profile samples landed in matchesWhere.
This includes native work and does not isolate boundary costs. Mac arm64
synthetic synchronous scans only. Retain TS. Next compare a per-query TS
plan and a batched Rust variant after qualifying both.

## G5, December 14, 2026

**Third-party component qualification and local distribution passed on macOS
arm64.** Starting from G4 main `6ebec89`, the
[qualification](migration-qualification-v1.md) ports the recursive query
predicate of [JSON Server at 89a34a4](https://github.com/typicode/json-server/tree/89a34a44b7a6a5311dc84f3b8a1b8b45c0905aea)
to Rust using Neon 1.1.1. The [integration review](migration-binding-review.md)
records all nine candidate repositories and the reason for selecting Neon.
The [G5 gate](evidence/migration-qualification-v1-gate.json) lists changed files,
commands, pinned inputs, evidence hashes and limits.

- The untouched application's frozen pnpm installation, build and official
  127 tests passed. The original and candidate each passed those 127 tests
  plus two separately resolved adapter tests. All 33 files matched upstream Git
  objects and remained unchanged. The native suite recorded 60 calls into Rust.
- An additional 10,206 matcher comparisons passed. G2 recorded 14 observations
  per implementation. G3 reviewed 41 findings under the pinned example policy
  and returned checked. Missing native code kept the original serving with
  visible fallback. Six live requests included three PATCH operations across
  two ownership transfers. Independent inspection and a second CLI restart
  verified all rows, schema metadata and the same final digest.
- `make migration-qualification MIGRATION_PACKAGE=work/migration-qualification-v1/accepted`
  packed version 0.1.0, installed it outside the repository with a fresh npm
  cache and pnpm store, and exercised all five CLI commands.
  `make verify test-bench test-report demo` passed 448 separate repository checks
  and the restart demo. Clippy with warnings denied, Rust formatting, Prettier
  and Git whitespace checks passed.

The upstream test glob omits a nested adapter test whose relative import repeats
the adapters directory. Its standalone failure was retained. A parent-specific
resolver corrects that path on both sides without editing the file. An initial
server run failed when production static files were resolved from the state
directory. The adapter now uses the project root and an explicit state file.
The first install smoke test exposed an incorrectly escaped newline in the
new CLI fixture. The corrected fixture and a fresh installation passed.

This qualifies a single JSON predicate boundary and a private local tarball.
The upstream application continues to handle HTTP, parsing, CRUD, sort, paging
and storage. No registry publication, deployment, general conversion or speed
claim follows. Existing service and G1–G4 implementations, tests, protocol and
baseline tags remain unchanged. A useful next qualification is a second
application with a different boundary and independent maintainers. Controlled
Linux performance work still requires a prepared host.

## G4 record — December 14, 2026

**G4 incremental adoption passed locally** on the G3 main revision
`2adc88382be6b476fa88f5576111430f43d3a379`. The
[G4 evidence record](evidence/migration-adoption-v1-gate.json) lists all changed
files, commands, code and artifact hashes, test counts and protected paths.

The [HTTP bridge](migration-adoption-v1.md) gives each component an independent
loopback address and stdin controls. A fresh G3 audit and pinned launch settings
gate candidate selection. Only one owner serves the component. Switching pauses
admission, drains requests, verifies state around shutdown and rechecks after
startup. Safe fallback is visible in events, status and response headers.
An uncertain response never causes a second dispatch.

Running Make in the home directory missed the repository Makefile. With the
pinned tools and `make -C /path/to/RustBucket`, both assessment clients reached
checked. The first real CLI rollback and 14 focused tests passed. Review added
shutdown-state comparison, saturation and rollback after candidate source drift.

- `make doctor` passed on macOS arm64. The full run from outside the checkout used
  `make -C /path/to/RustBucket verify test-bench test-report demo migration-example migration-http-example migration-adoption-example MIGRATION_RUN=work/migration-adoption-v1/command MIGRATION_HTTP_RUN=work/migration-adoption-v1/http MIGRATION_ASSESSMENT_RUN=work/migration-adoption-v1/assessment MIGRATION_ADOPTION_RUN=work/migration-adoption-v1/adoption`.
- **448 checks passed** (365 Node, 11 Rust, 72 Python), including 93 migration
  checks and 17 G4 cases. Both contract runs passed 117 checks, all six mutants
  were detected and 193 differential requests per target had no mismatch.
  Build, lint, formatting, restart demo and the G1–G4 examples passed.
- The live example sent seven requests through TypeScript → Rust → TypeScript.
  Rust rejected an atomic duplicate batch. A separate read-only connection
  verified integrity and every column of exactly three acknowledged rows.
  The local artifact audit reconciled nine inspections, both transfers, the
  final digest and all responses. G3 reconciliation reopened 12 more databases.
- Negative controls exercised stale and incomplete evidence, lock contention,
  startup and shutdown mutations, failed inspection and rollback, client
  saturation, process death, timeout, 500 and a lost response after persistence.
  Each ambiguous write appeared once in the synthetic journal.

The lock requires cooperating local processes. Only effects covered by the
inspector are checked. There was no production cutover or performance trial.
The frozen services, contract, G1–G3 code and tests, locks, benchmark protocol
and tags remain unchanged. The controlled Linux benchmark still needs a host.

G5 followed this milestone with an independently maintained application.

## G3 record — December 13, 2026

**PHASE: G3 migration assessment and agent handoff. STATUS: local PASS.**
Exact-head/main GitHub correctness checks and archive restoration are recorded in
the external G3 delivery manifest. The [product plan](MIGRATION_PRODUCT_PLAN.md)
governs this additive scope; G1/G2 are delivered through PRs #5/#6, with G2 main
`0ceea2c1e5f62f86822fb3a1d2d1ba871516ae78` as this phase's parent.

## Implemented

- `scripts/assess-migration.ts`: `assess`, `handoff`, `verify`, `status`, `audit`.
- Parser-backed file/line evidence, explicit entry/source inventories, package
  declarations and entry metadata, unresolved/dynamic module and runtime findings.
- Mandatory per-finding decisions and a generated developer/agent handoff that
  preserves original source, tests and the G1/G2 verification contract.
- Separate original/replacement build and test commands, bounded process execution,
  raw retained results, input/executable fingerprints and final target binding.
- Resumable tasks derived from fresh build/test and G1/G2 evidence; missing evidence
  stays pending, wrong/stale evidence blocks, and selected-baseline identity is checked.
- Real command and HTTP clients, Make/CI integration and [usage/limits](migration-assessment-v1.md).

This qualifies focused native tooling under G3. The existing pinned Prettier
TypeScript parser is used without adding dependencies. The pinned Rust-Anything
review informed boundaries, decisions and resumability; its executable, agent
setup, binding generator and front door were not run or incorporated.

## Commands and verified results

- `make doctor`: pinned toolchains available; environment log retained.
- `caffeinate -i make verify test-bench test-report demo migration-example migration-http-example migration-assessment-example MIGRATION_RUN=work/migration-assessment-v1/command-final MIGRATION_HTTP_RUN=work/migration-assessment-v1/http-final MIGRATION_ASSESSMENT_RUN=work/migration-assessment-v1/example-accepted`:
  **431 checks passed** (348 Node, 11 Rust, 72 Python), including **76 migration
  tests / 34 G3 tests**, builds/spec/schema/lint/format/Clippy, both unchanged
  117-case service suites and the TS→Rust→TS persistence demo.
- Six semantic mutants were rejected; existing differential verification passed
  193 requests per target with zero mismatches or execution errors.
- G1/G2 regression examples passed. G3's command client reached `checked` with
  four actual build/test commands and six G1 observations per target. Its HTTP
  client reached `checked` with four actual build/test commands and 22 G2
  observations, including five independent inspections per target.
- G3 tests exercised actual CLI commands from an external directory, failed port
  correction/resumption against the same original, and a real handshaked SIGTERM:
  failed evidence retained and owned child confirmed reaped.
- `node work/migration-assessment-v1/audit-artifacts.mjs work/migration-assessment-v1/example-accepted work/migration-assessment-v1/local-artifact-audit.json`:
  re-parsed source evidence, reconciled task/report checksums and source hashes,
  rehashed the command candidate binary, and re-opened **12 persisted HTTP test
  databases**. This audit did not rerun the archived executables.
- `git diff --check` passed. Exact files, code/evidence hashes and commands are in
  [the G3 gate](evidence/migration-assessment-v1-gate.json).

## Retained failures and corrections

The old TypeScript parser API was absent in pinned TypeScript 7; the existing
Prettier parser adapter was probed and qualified instead. Initial TypeScript type
errors in parser options/path narrowing were fixed before tests. The first real
command build exposed TS7's explicit `--ignoreConfig` requirement for standalone
files; the next example correctly stopped at unreviewed dynamic worker loading.
The fixed writer/reader tuple and Worker boundary were inspected and given
specific example decisions. Both failed attempts remain retained.

A 430-check full run passed before review found executable symlink canonicalization
could change a build launcher's argv0. A focused test reproduced the failure.
G3 now retains the selected launcher name while hashing the physical executable;
the regression and final 431-check gate passed. G1/G2 were not altered.

The December 10 launcher test retry did not execute because automatic approval
review hit a usage limit. The December 13 normal retry succeeded. Earlier passing
and failed runs remain separate from final acceptance.

## Preserved work and limits

Service code, schema, existing contract/harness/verification assertions, G1/G2
implementation, dependencies, benchmark settings and baseline tags are unchanged.
Historical source/evidence packages remain preserved. The exploratory Mac report
still applies only to frozen A/B; Rust M2 remains unbenchmarked. A controlled Linux
performance campaign needs a prepared dedicated host; correctness CI is not it.

G3 inventories and lexical resolution are explicit and incomplete by design.
There is no full call graph, transitive dependency analysis, automatic translator,
N-API/desktop conversion, Windows qualification or production cutover. Commands
are trusted, not sandboxed. Acknowledgments are supplied decisions, not proof of
human review. G3 audits require live project/tool/evidence freshness; G1/G2 retain
their separate offline audits. Examples are repository-authored, not G5 proof.

G4 followed this assessment milestone. See the current record above.
