# Verified progress

## Current state — December 13, 2026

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

**NEXT:** G4 incremental adoption: opt-in routing, visible fallback, explicit
single-write ownership and tested rollback. G5 then requires an independently
maintained application and installation/distribution qualification.
