# RustBucket reusable migration tooling

## Scope amendment — December 7, 2026

The user clarified that RustBucket should help other teams migrate their own
TypeScript systems to Rust. The original master plan delivered one measured
service migration; it did not deliver that general product. This additive plan
governs the new tooling. It does not change the original service contract,
baseline tags, historical harness, measurement protocol or performance claims.
The controlled Linux experiment remains a separate blocked workstream.

The product goal is a developer workflow for selecting a component, documenting
its behavior, implementing a replacement, checking the replacement and adopting
it reversibly. It must distinguish a checked component from an entirely migrated
application. A coding agent or developer writes the port; a green compilation
or a matching sample is insufficient evidence for cutover.

## Rust-Anything assessment

The earlier review prioritized tests for RustBucket itself and dismissed
whole-app orchestration because its two services were already complete. That
scope does not serve this new goal. The renewed
[code review](rust-anything-product-review.md) identifies useful architecture
across analysis, bindings, orchestration, side effects and gradual adoption.
Prefer integrating proven external capabilities after qualification to rebuilding
every language parser, profiler or binding generator inside RustBucket.

## Implementation sequence and gates

| Stage | Deliverable | Acceptance gate |
|---|---|---|
| G1 | Reusable command-level migration verification | An external project path and commands work without a log-ingestion API; record/check/audit; strict independent expectations; file persistence across restarts; drift rejection; negative controls and bounded process failures; documented reproduction |
| G2 | Reusable HTTP lifecycle and state adapters | Arbitrary readiness and request sequences, raw request bytes, semantic response contract, independent DB inspection/reset, restart and failure checks; existing RustBucket becomes one configured client |
| G3 | Migration assessment and agent handoff | Qualified integration with a pinned Rust-Anything version or focused native tooling; dependency/entry-point evidence, unsupported boundaries, explicit decisions, resumable tasks and verified build/test commands; no unapproved agent setup or automatic source rewriting |
| G4 | Incremental adoption | An opt-in bridge/front door with observable fallback, per-component enable/disable, side-effect ownership and tested rollback; never route a write twice during shadow comparison |
| G5 | Third-party qualification and distribution | Complete a migration of a nontrivial independently maintained app, preserve its original tests, document failures and limitations, validate fresh installation, and version the supported interfaces before claiming general product readiness |
| G6.1 | [Performance screening](migration-performance-v1.md) | Independent ordered outputs, matched repetitions, CPU, RSS and time observations, and rejection of invalid evidence |
| G6.2 | Batched Rust and optimized TypeScript candidates | Preserve G5, pass upstream and differential checks, independently verify ownership and storage after rollback, compare both controls and retain TS if the screen fails |
| G6.3 | [Project discovery and lexical scopes](migration-assessment-v1.md) | Detect entries without executing code, resolve shadowed identifiers, compare against Oxc and retain ambiguous, unresolved and coverage findings. Verify the installed package and unchanged JSON Server gates. |
| G6.4 | [Typed binding generation](migration-binding-v1.md) | Preview and generate a locked addon for explicit value types, verify strict consumer types and two native contracts, reject drift and semantic mismatches, demonstrate rollback without replay and repeat from a fresh local installation. |
| G6.5 | [Platform-specific native packages](migration-native-v1.md) | Verify a pinned package pair, install and reinstall offline without Rust, reject mismatched targets and changed artifacts, keep TypeScript available and test rollback. Record execution evidence separately for each host. |
| G6.6 | [LosslessCut Electron migration](migration-electron-v1.md) | Preserve all upstream tests, exercise Rust interval handling in the packaged desktop app, compare real FFmpeg job outputs and verify live, restart, missing-addon and source rollback. |
| G6.7 | [Electron performance qualification](migration-electron-performance-v1.md) | Pair complete jobs on recorded media, measure the integrated parser separately, verify outcomes and decide adoption. Keep TypeScript for the measured LosslessCut jobs. |
| G6.8 | [Reusable migration decisions](migration-decision-v1.md) | Compare isolated jobs and stages, evaluate per-call and batched bindings against matched TypeScript controls, validate rollback and replay pinned evidence offline in a fresh installation. |
| G6.9 | [Automated opportunity discovery](migration-opportunity-v1.md) | Measure V8 profiles and call counts independently, rank unlabeled candidates, calibrate numeric bindings, generate executable benchmark plans from reviewed cases and verify the linked decision offline and after installation. |
| G6.10 | [End-to-end orchestration](migration-orchestration-v1.md) | Link library discovery, a ranked boundary, reviewed port, benchmarks, actual upstream test coverage, opt-in adoption, failed enablement, live and cold rollback, and a portable audit on a larger application. |
| G6.11 | [Generated implementations](migration-implementation-v1.md) | Generate bounded Rust candidates, test against the original exports, produce guarded reversible patches and measure fresh whole-application processes before recommending deployment. |
| G6.12 | [Batch translation and lazy loading](migration-batch-v1.md) | Recognize collection pipelines and weighted scoring loops, generate bounded batches and deferred activation, verify routing and compare complete CLI jobs against original and optimized controls. |
| G6.13 | [Measured activation](migration-adaptive-v1.md) | Generate text kernels, fit a cold activation threshold with a separate veto set and qualify SQL Formatter through rollback. |
| G6.14 | [Workload-aware routing](migration-workload-v1.md) | Select the unmodified launch or a bounded scoring window before startup, verify against application controls, inspect stored results and test rollback. |
| G6.15 | [Unified strategy qualification](migration-strategy-v1.md) | Generate candidates, select a measured strategy, test new inputs and independently verify persisted output and rollback in two projects. |
| G6.16 | [Workload capture and migration economics](migration-economics-v1.md) | Count opt-in CLI work, qualify controlled environments and use observed frequency and full migration costs to gate a pilot. |
| G6.17 | [Developer onboarding and release checks](migration-cli-v1.md) | Keep ten existing commands, generate reviewable configuration without executing the project, replay evidence, test regular and offline installs, and prepare a local review patch. |
| G6.18 | [Controlled production qualification](migration-production-v1.md) | Verify both pinned applications on dedicated Linux hardware, check representative opt-in workload windows and reviewed prices, and independently reproduce pilot or retain decisions. |
| G6.19 | [Offline pilot kit](../qualification/pilot/README.md) | Verify private CLI installation and a native trial with fresh caches, check dispatch and persisted data independently, restore source and reject altered evidence. |
| G6.20 | [Large repository assessment](migration-repository-v1.md) | Partition the repository from actual imports, identify cycles and component boundaries, preserve assessment limits and replay a pinned assessment across the complete inventory. |
| G6.21 | [Repository migration planning](migration-sequence-v1.md) | Schedule dependency waves, prioritize review, generate affected checks and rehearse native changes and reverse rollback in a disposable tree. |

G6.19 is a parallel distribution check. It leaves the G6.18 hardware,
representativeness, consent and economics requirements in force.

G1 is delivered as `scripts/migrate.ts`, with a standalone text-statistics
TypeScript/Rust example. G2 adds `scripts/migrate-http.ts` and a configured
RustBucket client with an independent SQLite inspector; see the
[HTTP interface](migration-http-v1.md). Examples/tests are authored in this
repository, not a third-party adoption result. Local/CI evidence and publication
status belong in `docs/progress.md`. G3 adds focused native assessment and a
[developer/agent handoff](migration-assessment-v1.md): parser-backed source evidence,
explicit decisions, original/replacement build/test gates and tasks derived from
G1/G2 evidence. No upstream agent is launched and no source is automatically rewritten.
G4 adds a [local HTTP front door](migration-adoption-v1.md) per component,
with an explicit owner, visible fallback and independently inspected rollback.
G5 qualifies a [JSON Server component](migration-qualification-v1.md) using
a Neon Node-API addon, unchanged upstream tests, verified rollback and a local
npm tarball. The [binding review](migration-binding-review.md) explains the scope.

G6.6 qualifies one Electron main-process component on macOS arm64.
Browser UI conversion, Tauri adoption, additional platform APIs, installers and
Windows process management are separate qualifications.
Neither Rust-Anything's marketing nor this plan establishes those capabilities
for RustBucket.

## Completion and claims

Each gate needs actual execution evidence, negative controls, immutable original
behavior, retained failures and a reproducible command. Declared obligations
are a review checklist, not automatic proof that every behavior was discovered.
Performance is evaluated separately under matched conditions. A port may be
correct yet slower or not worth maintaining; the workflow must allow retaining
TypeScript. Repository publication, deployments and operational cutover follow
the user's authorization, not a passing verifier alone.
