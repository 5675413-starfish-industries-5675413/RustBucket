# AI-assisted implementation and review

This record describes observed work and decisions, not estimated productivity or
an invented human-review narrative. The user established the technical plan,
required frozen TypeScript-first sequencing, approved local checkpoints and
selected the exploratory Mac scope when a controlled Linux host was unavailable.
They retained the AC requirement and later selected Apache-2.0. After approving
the final local checkpoint, they explicitly requested the GitHub update. Main
and both unchanged baseline tags were then published. No service deployment
was requested or performed.

The agent implemented both services, the independent shared HTTP/process
harness, deterministic failure barriers, measurement recorder and analysis.
Generated code was treated as a candidate until executable checks passed. The
external expected behavior stayed frozen when Rust was introduced; the same
117 tests run against either supplied process target. Native unit tests supplement
rather than replace external validation. Independent Python SQLite inspection
checks persisted state after service termination.

Concrete review/failure examples retained in the repository:

- The first Rust full-suite run exposed a shutdown bug: waiting for storage drain
  without polling the HTTP server left the listener bound but unserviced. The
  shutdown coordination was corrected; the original F09 assertion then passed.
  See architecture.md and the Phase 4 evidence. No expected behavior was relaxed.
- Early k6 constant-rate smoke included a boundary iteration at exactly the end
  of the window. The input schedule was made explicit; surplus boundary iterations
  are recorded without sending extra requests. Failed smoke evidence remained.
- High-load recorder probes exceeded the generator CPU gate. Actual body hashes
  plus independent payload reconstruction replaced redundant payload accounting;
  new probes tested the change. Old invalid runs were not promoted to valid.
- E3 v1 missed one of 71,000 scheduled requests despite zero drops. Source review
  and no-HTTP probes isolated executor-deadline behavior. The guard was versioned,
  reviewed and committed before fresh trials; count, persistence and recovery
  thresholds were unchanged. The first guarded controller launch then exposed
  an omitted CLI allowlist entry. That launch failure was retained and fixed
  before collecting the ten valid recovery runs.
- AC checks stopped the guarded campaign before its fifth pair. A continuation
  audited all eight completed runs and ran only the missing pair after AC returned
  and fresh verification passed. It did not retry failed measurements invisibly.
- Postcollection review required rejection counts beside successful latency and
  RSS. The final report explicitly preserves Rust's higher median overload
  rejection percentage and the inconclusive capacity ranking.
- Phase 7's first verification encountered readiness timeouts while the host
  slept for 437 seconds. The failed log and power trace were preserved; unchanged
  checks passed with temporary idle-sleep prevention. Test deadlines were not
  increased. Clean-source verification then passed independently.

Synthetic offline controller tests verify stop/no-retry behavior, missing
manifests, frozen schedules and invalid evidence rejection. They are labeled as
tests, never as benchmark measurements. Figures are generated from hash-checked
raw runs and independently inspected, not drawn with invented values.

No reliable agent/human labor-time accounting exists. Line counts are physical
source counts, not a productivity comparison. No independent human code audit is claimed. Remote CI evidence is recorded in
github-delivery.md. Remaining platform, audit and measurement limitations
are explicit in limitations.md and progress.md.
