# Verified progress — 2026-11-13

## Phase 0 — PASS (applicable skeleton/tooling gate)

Empty upstream cloned locally on unborn main; no previous files or commits. No
push/deploy/reset/history edits. Imported AGENTS and master plan verbatim.

Files: .editorconfig, .gitignore, .node-version, AGENTS.md, Makefile, README.md,
package.json, package-lock.json, rust-toolchain.toml, tsconfig.json,
scripts/check-env.py, scripts/toolchain.ts, docs/CODEX_MASTER_PLAN.md,
docs/decisions.md, docs/progress.md.

Commands/results: `make doctor` exit 0 with workspace-local PATH; `npm ci --offline
--ignore-scripts --cache ../work/npm-cache` exit 0 (20 packages); `npm run build`
exit 0; `node dist/scripts/toolchain.js` exit 0; `npm run format:check` exit 0;
`git diff --check` exit 0. Initial formatter failed on empty directories; glob
patterns corrected. npm install audit reported 0 findings for these 20 tooling
packages, not a claim about uninstalled backend dependencies.

Actual tools: macOS 26.6.2 ARM64; Node 26.13.1/npm 11.20.0; rustc 1.100.0
(0ef1bc386), cargo 1.100.0; k6 2.4.0; Python 3.15.2. CLI SQLite 3.51.0;
Python SQLite 3.54.1. Node archive SHA256:
aec2514ea1ceb2ba52455e9ec65986f6749a06dd759e5db2a72e6889668c9735.
k6 archive SHA256: 5715745adf4e5ebc92965b26b7785e54e685a370466448cb587b383330a24f20.
Tools were installed outside the checkout in ../work/toolchains, without shell
profile changes. Reporting has no code/dependencies yet; Python inspectors use
only the standard library. No Rust service/package/lock exists before its gate.

## Phase 1 — PASS (contract and harness existence gate, NOT service conformance)

Files: spec/{openapi.yaml,behavior.md,errors.md,error-catalog.json,
runtime-defaults.json,hashes.json,compatibility-matrix.md}; storage/{schema.sql,
sqlite-settings.md}; scripts/{validate-spec.ts,check-schema.py,inspect-db.py};
tests/harness/{process.ts,process.test.ts,stub.ts,inspect.ts};
tests/fixtures/events.ts; tests/contract/{api.test.ts,failure.test.ts};
tests/interop/README.md; README.md and package commands.

Commands/results: `make verify` exit 0: OpenAPI 3.1 valid, 6 normative file hashes
verified, 4 independent SQLite tests passed, 7 harness/fixture tests passed,
TypeScript build/typecheck and formatting passed. `npm run test:contract` exit 1:
115 tests, 0 passed, 115 failed, 0 skipped/cancelled against missing service/test
binaries. Expected-red raw output is local ignored work/phase1-missing-service.txt.
No backend acceptance tests have passed. Missing executables are never skipped.

The first sandboxed lifecycle run had 3 passes/3 failures due to listen EPERM;
rerunning with loopback permission passed all 6 then-existing tests, and final
verification passed all 7 after adding the fixture test. Syntax/type errors in
the first draft were corrected before successful verification. Schema tests
exercise actual WAL database constraints, rollback, read-only reader, indexes,
collations, version and connection settings. Stub tests validate teardown only.

Risks: the contract suite has not yet run against a real service. Backend-native
SQLite versions/flags remain unknown. No Linux crash suite or benchmark exists.
No baseline commit/tag or performance claim exists. Local test listeners require
sandbox escalation; this is not a service failure.

Next: Phase 2 — implement the TypeScript baseline and make unchanged external
contract/recovery tests pass before freezing/tagging or benchmarking. Rust source
implementation remains gated on Phases 2 and 3.

## Phase 2 — VERIFIED CODE; baseline freeze pending Git authorization

Implemented production Fastify API, strict duplicate-aware JSON/Unicode/calendar
validation, exact errors, bounded global/count/byte/read admission, one dedicated
writer and reader Worker, verified SQLite initialization, atomic commit/rollback,
read ordering/filtering, failure state and bounded graceful shutdown. Production
entrypoint ignores fault environment. Separate test executables implement
handshakes; no test executable is in the production build directory.

Files added: services/typescript/package.json, services/typescript/tsconfig.json,
services/typescript/src/{main,app,config,errors,validation,admission,pool}.ts,
services/typescript/src/workers/{core,storage,writer,reader}.ts,
tests/service/{unit.test,production.test,test-main,test-worker}.ts,
scripts/record-baseline.ts, docs/{architecture,limitations}.md,
docs/evidence/{phase2-verification.txt,typescript-runtime.json,
npm-audit-summary.json,dependencies.json,changed-files.txt}. Updated root
package/lock/workspace, Makefile, tsconfig, README, decisions/progress and
compatibility catalog. Added regression assertions for fatal worker death during
drain and malformed query suffixes; existing expected results were not weakened.

Commands and results:

- `npm ci --offline --ignore-scripts --cache ../work/npm-cache`: exit 0, 68 packages
  installed from lock/cache. The packaged native binding loads successfully;
  no native install script was needed on this host.
- `make verify`: exit 0 after the clean reinstall. 117 external tests passed,
  9 unit/production checks passed, 7 harness tests passed, 4 SQLite tests passed
  (137 total; zero failed/skipped). Includes build, strict typecheck, compiler
  lint (unused/fallthrough checks), format check, OpenAPI/hash validation and
  git diff --check. Full successful output: docs/evidence/phase2-verification.txt.
- `node dist/scripts/record-baseline.js`: exit 0. Actual production worker metadata,
  exact persisted event after stop, integrity_check=ok, schema version=1,
  page_size=4096, WAL and all compiled JS hashes are in typescript-runtime.json.
  Both better-sqlite3 connections report SQLite 3.54.1 and verified settings.
- `npm audit --json`: exit 0, 0 reported vulnerabilities at scan time. Dependency
  inventory/metadata are retained; this is not a vulnerability-free guarantee.
- `rg 'RUSTBUCKET_FAULT|test-main|test-worker' services/typescript/dist`: no matches.
  P01 also proves configured fault environment cannot activate production hooks.

Failures found and corrected: initial full external run 112/115; worker-failure
exit stalled and repeated SIGTERM interrupted drain. Focused rerun exposed idle
HTTP keep-alive sockets surviving drain; explicitly closing idle sockets after
storage completion fixed it. Added fatal-during-drain regression. Read-only DB
startup check initially failed: added OS writer-access check because WAL can
permit startup despite a read-only base file. That negative test initially leaked
an unexpected successful subprocess; it was terminated and cleanup fixed. Final
clean run is green. Final review fixed query parsing after a second '?' and
prevented framework-shaped errors during shutdown. No tests were weakened.

Gate remainder: the user's request forbids Git history changes without
permission. No commit/tag has been made. To finish Phase 2, authorize the reviewed
local initial commit and `baseline/typescript-v1` tag (no push or history rewrite).
The exact source file manifest is docs/evidence/changed-files.txt. Until the
baseline commit/tag exists, Phase 3 and all Rust implementation remain gated.

Risks: no CI/Linux run, sustained overload RSS evidence, benchmark calibration,
A/B measurement or interoperability yet. The macOS ARM64 measurements here are
correctness checks, not performance results. The npm native binary, Python and
CLI bindings must continue to be identified separately.

Next concrete step: locally commit this verified candidate and tag
baseline/typescript-v1, record its SHA, then build/run the Phase 3 measurement
harness twice before implementing Rust.

Final source audit: compiled-file hashes matched the recorded evidence, and the
ZIP matched every candidate source byte. `git diff --no-index --check /dev/null
<file>` was also run for every new file (ordinary git diff does not examine
untracked files). This found two trailing Markdown spaces in the imported master
plan; only those spaces were removed, with no specification text changed. The
per-file whitespace audit then passed. Source snapshot was regenerated.

## Approved baseline freeze — Phase 2 PASS

User authorized the local baseline commit/tag and continued execution. Executed
`git add <reviewed files>`, `git diff --cached --check`,
`git commit -m 'Implement verified TypeScript baseline and contract harness'`,
and `git tag baseline/typescript-v1`, all exit 0. Tag resolves to
`041d5eaed0c1330e7dcde175afb576dc90ef49f0`. Working tree was clean immediately
after tagging. No push, deployment or history rewrite occurred. The preceding
pending-authorization section describes the prior state, now resolved.

Next: Phase 3 measurement tooling, calibration and two independently verified
preliminary TypeScript runs against this frozen source. No Rust implementation
is permitted until that gate passes.

## Phase 3 — IN PROGRESS

Added deterministic synthetic fixture generator, six workload profiles, k6
arrival-rate script, Python process sampler/orchestrator, independent exact DB
verification and raw-hash-verifying report parser. psutil 7.2.2 installed in
.venv; tests use the standard library otherwise. Frozen baseline files unchanged.

First real smoke `smoke-001` was retained INVALID: k6 scheduled 201 requests at
20/s for a 10-second measure window (one exactly at the end), while the fixed
workload expected 200. All 241 acknowledged warmup+measure events were persisted;
zero generator drops. Updated generator to record-but-not-send boundary
iterations, preserving exact input sequence for A/B. The invalid run is not
retroactively declared valid. Methodology documents the correction.

Six measurement-tool tests pass, including deterministic fixture regeneration,
missing/altered acknowledged-row detection, 429-vs-ambiguous reconciliation,
seed corruption, latency status separation and atomic manifests. Early tests
reported Python SQLite connection ResourceWarnings; explicit closing fixed the
runner, and all six passed with ResourceWarnings promoted to errors.

Next: valid smoke, two complete preliminary runs with identical configuration,
raw-data report regeneration and gate review. Rust remains unimplemented.

## Phase 3 — PASS (preliminary measurement gate, 2026-11-15)

Files: bench/requirements.txt, bench/README.md, bench/datasets/{generate.mjs,
fixtures.json}, bench/k6/workload.js, bench/workloads/{write-small,write-batched,
read-filtered,mixed-80w-20r,mixed-20w-80r,overload-step}.json,
bench/runner/{run.py,test_runner.py}, bench/report/summarize.py,
results/README.md, docs/methodology.md, docs/evidence/phase3-preliminary.json,
docs/evidence/phase3-mixed-smoke.json; updated Makefile, README and progress.

Commands/results:
- `.venv/bin/python -W error::ResourceWarning bench/runner/test_runner.py`:
  8 passed, 0 skipped. Includes missing-k6 retained failure and live process sampler.
- `bench/runner/run.py --smoke --run-id smoke-002`: valid, 240 exact persisted
  events (40 warmup, 200 measure); zero generator drops.
- `bench/runner/run.py --profile write-small --run-id preliminary-a-001 --pair p0001`
  and same command with preliminary-a-002: both valid, each 30s warmup + 120s
  measure + 30s cooldown (+5s idle), 3000 exact persisted events, 2400 measured
  201s, 20 committed events/s, zero errors/drops, POST p95 3ms. All samples and
  CPU headroom/overhead checks passed. Median measured service RSS was
  106.5703125 and 106.171875 MiB, respectively. These are low-rate local values,
  not a sustainable capacity result or evidence that one language is better.
- `bench/runner/run.py --smoke --profile mixed-80w-20r --run-id smoke-mixed-001
  --pair p0001`: valid, exact seed-row and acknowledged-event reconciliation.
- `bench/report/summarize.py results/raw/preliminary-a-001
  results/raw/preliminary-a-002`: exit 0; all raw hashes match and recomputed
  summaries equal stored values. Source/profile/fixture/request-sequence/initial
  DB hashes match across runs. Same parser validates mixed smoke.
- Frozen service, schema, contract, dependency and build files remain identical
  to baseline/typescript-v1. No baseline test assertions changed in this phase.

Raw artifacts retained under results/raw/<run-id>, including invalid smoke-001.
The two full runs occurred 2026-11-14T03:31Z and 2026-11-15T08:13Z. They establish
repeatability, not controlled cross-time comparison. Both use macOS ARM64 with
uncontrolled local load/thermals and a co-located generator. No final A/B,
capacity curve, Linux result or migration recommendation exists. Full ramping
overload measurement remains a later campaign task; its profile is implemented.

Next: Phase 4 equivalent Rust service, unchanged external contract/recovery tests,
Rust native checks, then TS→Rust→TS interoperability on one stopped-between-handoffs
SQLite file. Final A/B requires new interleaved runs of frozen A and verified B.

## Phase 3 checkpoint — saved

User explicitly approved the Phase 3 local checkpoint. Commit `3b1a657`
(`Add verified preliminary TypeScript benchmark runner and evidence`) exists.
The TypeScript baseline tag remains unchanged. No push or history rewrite.

## Phase 4 — verification PASS; B freeze pending authorization

Implemented equivalent Rust service with one asynchronous HTTP thread, one
blocking SQLite writer, one blocking reader, bounded permit-owned operations,
strict duplicate-aware iterative JSON parsing, transactional writes, deterministic
queries, readiness/fatal states, and deadline-bounded graceful drain. Production
build excludes fault hooks; the test feature uses a separate target directory.
Added native checks and TS→Rust→TS database interoperability/production-isolation
checks. Exact changed-file manifest: `docs/evidence/phase4-files.txt`.

Commands executed (workspace-local pinned toolchains on PATH):
- `make verify-rust`: exit 0. Release build, separate fault build, 9 Rust unit
  tests, 117 unchanged external contract/failure tests, 2 interoperability and
  production-isolation tests; all 128 passed, zero failed/skipped/ignored.
- `cargo fmt --all --check`: exit 0.
- `cargo clippy --locked --all-targets --all-features -- -D warnings`: exit 0.
- `node dist/scripts/record-rust.js`: exit 0; runtime metadata, binary/toolchain,
  lockfile/schema/spec hashes recorded.
- `cargo metadata --locked --offline`: dependency inventory, 65 packages.
- `npm run lint`, `npm run format:check`, `git diff --check`: exit 0.
- `git diff baseline/typescript-v1 --exit-code -- services/typescript spec
  storage tests/contract tests/harness package.json package-lock.json
  tsconfig.json .node-version`: exit 0. Frozen implementation/contract/tests
  remain unchanged.

Evidence: `docs/evidence/phase4-verification.txt`, `rust-runtime.json`,
`rust-dependencies.json`, `sqlite-comparison.json`; raw first failing and final
passing logs retained in ignored `work/`. The first complete Rust run failed F09
(graceful drain): the network future stopped being polled while waiting for
storage, causing a racing request timeout. Fixed concurrent network/storage drain;
focused F09 and then the complete unchanged suite passed. No assertion weakened.

Both bindings report SQLite 3.54.1 and matching explicit runtime settings.
Compile options differ (exact lists recorded); these are full-stack comparison
confounders. No Rust-only tuning or contract amendment. macOS ARM64 verification
does not establish Linux CI behavior or controlled benchmark performance.
`cargo audit --version` failed because cargo-audit is unavailable; the inventory
is not a vulnerability clearance. No A/B winner, capacity or power-failure claim.

Next: obtain authorization for the concrete local B commit/tag, then freeze the
verified source as B-equivalent. Phase 5 requires that checkpoint, calibrated
matched workloads/SLO committed before final trials, and a controlled environment.
The current local host can support exploratory measurements only. Phase 5 has
not passed and no final A/B campaign has been run.

## Phase 4 — PASS; approved B freeze

User approved the local Rust baseline commit/tag. Executed `git add
--pathspec-from-file=docs/evidence/phase4-files.txt`, `git diff --cached --check`,
`git commit -m 'Implement verified equivalent Rust backend and interoperability'`
and `git tag baseline/rust-equivalent-v1`, all exit 0. B-equivalent is
`8d3aa36d30137a3dde5ec7de3c352c96a36438ed`; working tree clean immediately after
tagging. A tag unchanged; no push, deployment or history rewrite.

Phase 5 tooling now in progress. Added variant-aware frozen build verification
and a fail-closed exploratory pair checker. Twelve tooling tests passed (eight
runner, four pairing); actual fresh paired smoke checks are next. The final
campaign gate remains unmet: workloads/SLO need calibration and a pre-results
checkpoint; this workstation has no controlled load/thermal conditions.

## Phase 5 — exploratory tooling verified; campaign incomplete

User chose to continue explicitly exploratory Mac measurements. This is not a
controlled Linux campaign. Both service baselines remain unchanged.

Implemented `--variant` selection with tag-owned build evidence, pair checks
that reject mismatched provenance/input/settings/overlapping runs, independent
persisted-data reinspection, AB/BA pilot orchestration, and PNG/SVG pilot plots.
`make test-bench`: 13 passed (8 runner + 5 pairing/report), zero failures/skips.
The report regression verifies exact seed data even if corrupted files are
rehashed. Fixed Python SQLite tuple vs persisted JSON array normalization during
report reinspection; no database assertion removed.

Actual commands/results:
- `bench/runner/run.py --variant typescript --smoke --profile write-small
  --run-id paired-smoke-a-001 --pair s0001`, then identical Rust variant/run ID
  paired-smoke-b-001: both valid, 200 measured 201s and 240 exact rows each.
- `bench/report/pair.py results/raw/paired-smoke-a-001
  results/raw/paired-smoke-b-001`: matched-exploratory.
- `bench/runner/pilot.py --campaign-id interleaved-mixed-smoke-001
  --profile mixed-80w-20r --pairs 2 --smoke`: valid-exploratory, actual ABBA order.
  All four runs: 164 measured POST 201s + 36 GET 200s, zero errors/drops;
  100,000 exact seed rows + 1,970 exact acknowledged rows after warmup/measure.
- `make bench-pilot CAMPAIGN_ID=matched-full-pilot-001 TRIAL_PAIRS=1 PILOT_FLAGS=`:
  valid-exploratory. New A then B, each 30s warmup/120s measurement/30s cooldown.
  Both: 2,400 measured POST 201s, 20 committed events/s, successful POST p95 3ms,
  all 3,000 acknowledged events independently matched, zero drops/errors.
  This is one low-rate pair, not an estimate of sustainable capacity.
- `bench/report/plot_pair.py results/raw/matched-full-pilot-001-01-typescript
  results/raw/matched-full-pilot-001-01-rust --output ../outputs/RustBucket-pilot-figures`:
  exit 0; PNG/SVG summary and RSS timeline rendered and visually inspected.
  Actual plotting dependencies installed locally and pinned from pip freeze.

Evidence: docs/evidence/phase5-{paired-smoke,interleaved-smoke,full-pilot}.json;
raw immutable run directories in results/raw, including per-run manifests,
request ledgers, k6 metrics, process samples and persisted databases. The figure
folder includes verified source data, input-manifest hashes and artifact hashes.

Next in progress: actual overload-step calibration on A then B. Final Phase 5
still requires calibrated/frozen workloads and SLO, at least five independent
trials per implementation/profile, capacity/recovery evidence and complete
figures. No final ranking or migration recommendation is supported yet.

### Phase 5 calibration outcome and combined verification

Both real `overload-step` runs are retained INVALID. Commands:
`bench/runner/run.py --variant typescript --profile overload-step --run-id
overload-pilot-a-001 --pair o0001`, followed by Rust variant/run ID
overload-pilot-b-001. A: generator 0.870 cores exceeded the <0.8 gate, zero drops.
B: 3,668 generator drops, 0.826 generator cores, sampling gaps up to 5.117s.
Exact DB verification passed for every acknowledged event (374,050 A / 330,390 B)
and all 100k seed rows per run. No comparison is accepted from these runs.
Evidence: docs/evidence/phase5-overload-invalid.json plus retained raw manifests.

Updated root `make verify`, `make test-contract`, and `make test-recovery` to
cover both backends. Actual `make verify` exit 0: 265 checks passed (4 schema,
7 harness, 9 TS native/production, 117 TS shared, 9 Rust native, 117 Rust shared,
2 interoperability/isolation), zero failures/skips. Build, OpenAPI validation,
format, lint and Clippy also pass. Log: docs/evidence/phase5-combined-verification.txt.
Frozen A/B source/contract diffs remain empty. Plot artifacts and provenance are
in docs/evidence/pilot-figures; review narrative is docs/phase5-pilot-report.md.

Phase 5 remains PARTIAL. Next concrete step is generator/sampler calibration at
lower rates and a sustained recovery tail, followed by a pre-results committed
workload/SLO and replicated matched trials. Save the reviewed measurement tooling
and evidence in a separately authorized local checkpoint first; no baseline tag
needs moving, and no push or history rewrite is proposed.

Checkpoint preflight caught trailing whitespace in previously untracked generated
SVG paths. Plot export now normalizes line endings/trailing spaces before hashing.
Regenerated figures parse as XML; PNGs remain byte-identical. No measurements or
chart values changed. The initially attempted commit did not execute.

## Approved measurement checkpoint and calibration continuation

User approved the local measurement checkpoint. After normalizing generated SVG
whitespace and verifying byte-identical PNGs, the staged whitespace gate passed.
Commit `51c08567365fc074c5b7321f167e4b481971ab57` saves the reviewed 26 files.
Both baseline tags remain unchanged; tree was clean after commit. No push.

Added a separate short-calibration mode (2s idle, 10s warmup, 30s measure,
5s cooldown) with explicit positive rate override, plus a predeclared plan for
100/250/500 requests/s on mixed-80w-20r, in AB/BA/AB order. The orchestrator
attempts both variants at every listed rate, retains every invalid result, and
never creates a pair comparison from an invalid run. All existing validity
thresholds are unchanged. A separate recovery-tail profile holds low offered
load for 30s after the ramp; overload must be observed rather than assumed.

Before running: 13 measurement-tool tests passed; three invalid CLI combinations
were rejected with exit 2 and no run directory; recovery profile durations sum
correctly and its low-load tail is 30s. `git diff --check` passed.
Actual calibration in progress:
`.venv/bin/python bench/runner/calibrate.py --campaign-id rate-calibration-001`.
Its plan and source hashes are recorded before each measured run. These short
probes do not satisfy final replication, capacity or SLO gates.

### Calibration findings and recorder correction

First 100/250/500 mixed sweep completed: A and B valid at 100 and 250; both 500
runs failed the unchanged generator CPU gate. Evidence:
docs/evidence/phase5-rate-calibration-v1.json. Compact ledger v2 reduced stored
request bytes but did not resolve the 500-rate CPU failure; its second sweep is
retained under rate-calibration-compact-001*. No failed run was relabeled.

A separate synthetic k6 probe measured 1,000 byte-counting loops at
1735/1740/1745ms versus native SHA-256 at 5/5/4ms. Python independently verified
the 9,411-byte payload and hash. Exact probe source/results:
docs/evidence/ledger-cost-probe{,-source}.json/.txt (source is the .txt file).
This is a diagnostic of generator overhead, not backend performance.

Ledger v3 removes the interpreted byte loop: the verifier derives byte length
from the exact UTF-8 payload whose SHA-256 matches the actual sent body. Old
v1/v2 ledgers remain supported. Post-load ledger processing is now labeled
ledger-verification instead of extending the measured sampling phase.

Actual new 500-rate commands: bench/runner/run.py --variant typescript|rust
--profile mixed-80w-20r --calibration --rate 500 --run-id rate-v3-500-a-001|b-001
--pair c0500. Both VALID, identical request sequence and initial DB to each other
and to the original probes. Each 15,000 measured requests, zero errors/drops,
159,920 exact acknowledged rows. Generator CPU: A 0.2723, B 0.2679 cores.
The pair report is docs/evidence/phase5-rate-v3-500.json. Gates unchanged.

Recovery-tail profile v2 is predeclared before execution: low 20, ramp to 1000,
30s at 1000, ramp down, 30s at 20; total 90s/41,000 intended measured requests.
Recovery requires observed 429s before the tail, sufficiently populated 5s
bins, zero non-success outcomes, POST p95 <500ms / GET p95 <250ms for at least
10s sustained through the tail end. A separate rolling 5s generator CPU check
must stay below 0.8 cores before accepting a recovery classification. The report
cannot invent overload or claim recovery from an empty tail. 18 tooling tests
pass (10 runner, 5 pair, 3 recovery), with corruption/empty-tail/latency checks.
A new TypeScript recovery probe is running; no recovery result is claimed yet.
