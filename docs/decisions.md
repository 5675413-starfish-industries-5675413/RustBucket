# Decisions

- **ADR 001 — controlling requirements:** the remote was empty (no commits, main unborn). The supplied master plan and AGENTS file were copied verbatim. The supplied startup prompt is contextual material, not a separate override of the user's execution requirements.
- **ADR 002 — toolchain:** Node 26.13.1, npm 11.20.0, Rust 1.100.0, k6 2.4.0. Verified against official release metadata on 2026-11-13. Tool installs are local to the task workspace; global shell configuration is unchanged. This host is macOS ARM64; it is not the canonical Linux x86_64 performance environment.
- **ADR 003 — independent verification:** the external TypeScript harness uses HTTP and a separately invoked Python SQLite inspector. It must not import service validation/storage code. Stub processes test lifecycle mechanics only.
- **ADR 004 — no license invented:** the empty remote supplied no licensing intent. No LICENSE or invented authorship is added.
- **ADR 005 — no premature backend:** no Rust sources or Cargo manifest before Phase 2 and 3 pass. Toolchain installation is environment preparation, not implementation.
- **ADR 006 — contract clarifications:** limit uses canonical positive decimal (no leading zero or plus); duplicate JSON keys and malformed Unicode are bad_request; known-route methods (including HEAD/OPTIONS) are method_not_allowed. HTTP framing failures are outside the completed, validly framed request contract. No public query-by-ID endpoint is added; uncertain delivery can only be reconciled through bounded filters or operator database inspection in v1.

- **ADR 007 — compiled fault isolation:** the production entrypoint never reads
  RUSTBUCKET_FAULT and cannot create test control readers or shared-memory
  barriers. The separate test entrypoint injects hooks; measured production
  builds contain no test entrypoint/worker files. Hook call sites are inert
  without injection. This must be independently tested before benchmarking.
- **ADR 008 — startup verification:** a writer must acquire and roll back an empty
  IMMEDIATE transaction before readiness, verifying write access without storing
  test rows. Existing schema is compared before any initialization or repair.

- **ADR 009 — freeze authorization:** the direct user instruction prohibits Git
  history changes without authorization. Although the supplied plan calls for a
  local baseline commit/tag, explicit approval is requested for this concrete
  verified candidate before the first commit. No push is proposed. Phases 3/4
  remain gated until the frozen baseline exists.

- **ADR 010 — imported whitespace:** removed only two trailing Markdown spaces
  from master-plan blockquote lines after a per-file Git whitespace audit; all
  substantive supplied specification text is preserved.

- **ADR 011 — explicit license selection:** on 2026-11-28 the user selected
  Apache-2.0. This supersedes ADR 004's undecided state. Root LICENSE contains
  the official text; no fictional authorship was added. Frozen package manifests
  were preserved rather than changed for postmeasurement metadata.
- **ADR 012 — measured scope and C decision:** the user authorized exploratory
  Mac measurements and retained AC gating. The completed results establish a
  memory benefit on that host, not a capacity ranking or general language claim.
  Optional optimization C is skipped because the capacity/environment uncertainty
  does not justify a new tuning experiment. See phase5-results.md/final-report.md.
- **ADR 013 — future reproduction:** full campaign v2 retains E1/E2 settings and
  selects the separately verified E3 zero-arrival guard. Historical v1 plans,
  invalid runs and the measured 95eb702 recovery provenance remain unchanged.
  New orchestration must be committed before future collection. Local correctness
  and clean-source reproduction do not stand in for remote Linux CI execution.
