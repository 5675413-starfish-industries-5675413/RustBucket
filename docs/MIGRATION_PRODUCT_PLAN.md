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

Desktop applications can initially use a command boundary for background work.
Electron integration, browser UI conversion, Tauri adoption, native platform
APIs, installers and Windows process management are separate qualifications.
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
