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
