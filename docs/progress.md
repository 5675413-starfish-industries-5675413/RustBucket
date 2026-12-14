# Verified progress

## Current state — G5, December 14, 2026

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
