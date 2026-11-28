# Verified progress

## Current state — November 27, 2026

Phase 5 is **PARTIAL; corrected E3 campaign running**. The original campaign and its
continuation contain **64 attempted trials: 62 valid, two invalid**. E1 is complete
at 25 matched pairs (five pairs for every profile). E2 search and confirmations
are complete under the predeclared stop rules. The first E3 trial is invalid:
70,999 of 71,000 scheduled requests, with zero dropped iterations. No failed trial
has been replaced, relabeled, or retried. The separately versioned E3 campaign
`mac-recovery-v2-001` passed both preflights but failed CLI dispatch before any
service or measurement started. Its failed controller record is retained.

The authorized follow-up checkpoint is `95eb7020ce707212a86966eed7dea24e6946a3fb`
on `main`. Both baseline tags
are unchanged. The services, contract, shared assertions, original workloads and
existing benchmark code are unchanged. The 29-file analysis/amendment candidate
was verified byte-for-byte against its reviewed source ZIP and committed after
the user instructed “continue”. No push or deployment has occurred.

| Phase | Status | Evidence |
|---|---|---|
| 0 environment | PASS | Pinned toolchains, locks, doctor checks |
| 1 contract/harness | PASS | Frozen schema/specification/external tests |
| 2 TypeScript A | PASS | 137 checks; baseline/typescript-v1 at 041d5ea |
| 3 preliminary A | PASS | Actual repeated measurements; checkpoint 3b1a657 |
| 4 equivalent Rust B | PASS | 128 checks and interoperability; baseline/rust-equivalent-v1 at 8d3aa36 |
| 5 matched A/B | PARTIAL | E1/E2 collected and audited; Corrected E3 campaign running; failed launch retained |
| 6 optional C | NOT STARTED | Decide after equivalent A/B evidence |
| 7 final delivery | INCOMPLETE | CI, final report, clean-checkout reproduction and claims audit remain |

## Latest verified results

- Fresh `make verify test-bench` passed: **286 checks**, production builds,
  OpenAPI, lint, formatting and Clippy. Log: `work/recovery-v2-candidate-preflight.log`.
  Separately, `.venv/bin/python -m unittest discover -s tests/report -v` passed
  **24 tests** (including six new amendment/controller checks).
- Original audit: 36 valid runs, 576 artifact hashes, 2,580,180 exact acknowledged
  events. Continuation audit: 28 runs, 448 artifact hashes, 26 valid and two invalid;
  fresh DB inspections matched 10,535,190 acknowledged events in its valid runs.
  Combined valid-run total: **13,115,370 exact acknowledged events**.
- Separate fresh DB inspections of both invalid runs matched another 1,453,740
  acknowledged events and their recorded rejected-row/integrity checks. Persistence
  verification does not repair their measurement validity.
- Five full E1 reports regenerated from 50 raw runs. CSV counts, artifact hashes
  and SVG syntax verified. Both newly completed mixed-profile figures inspected.
  All E1 requests succeeded; no generator drops. Medians/ranges and provenance:
  `docs/evidence/campaign-001-e1-complete-statistics.json` and delivery report folders.
- E2 confirmed TypeScript at **750 requests/s**, Rust at **500 requests/s**, with
  five passing trials each. TypeScript's valid 1,000 requests/s run failed the
  99% HTTP-success SLO (98.0025%). Rust's 750 requests/s run was invalid because
  of 65 dropped iterations. **A capacity ranking is not established.**
- E3 v1 stopped after its first invalid TypeScript trial. All 566,910 acknowledged
  events in that run persisted exactly. No valid E3 pair exists.

## Scheduler diagnosis and concrete amendment

Pinned k6 v2.4.0 source schedules the last arrival at the executor deadline, then
can cancel before dispatch. A no-HTTP, no-backend probe reproduced 70,999 iterations
and zero drops. Adding a zero-rate executor guard produced 71,000 and zero drops in three separate probes.
This is scheduler diagnostics, not service performance evidence; see
`docs/recovery-scheduler-amendment.md` and its diagnostic artifact manifest.

Candidate `recovery-final-v2` preserves the original 120-second rate curve,
71,000 requests, payloads, VUs, seed, recovery bins and thresholds. An instantaneous
transition to zero arrivals followed by one second of zero arrivals extends the
executor deadline to 121 seconds; the load window remains 120 seconds. The workload JS, measurement/persistence logic and recovery classifier remain
unchanged. The runner CLI needs the new profile registered in its allowlist and
in its existing ramp-option restrictions; that correction is now tested. A new E3-only
controller runs five fresh interleaved pairs, checks the original backend/host
invariants, requires committed settings and AC, and stops on invalid measurement.
Six new tests reject changed loads/gates/invariants and verify failure retention.
Dry-run validation passed but did not exercise the child CLI. The first amended
controller launch exposed that missing integration: argparse rejected the new
profile. A follow-up test now invokes the real CLI for both variants in a scratch
repository with tools intentionally absent, proving dispatch reaches the tool gate
without starting a service. Other tests verify forbidden ramp overrides and
retention of a child launch failure/exit code. Post-fix checks: **21 benchmark-tool
tests and 27 offline tests pass**. No threshold or service behavior changed.

## Evidence and commands

- `scripts/audit-benchmark-evidence.py --controller results/raw/mac-exploratory-001-continuation-001 --output ../outputs/RustBucket-continuation-001-audit-028.json` (with `.venv/bin/python`): exit 0.
- `scripts/report-replicated-pairs.py` (with `.venv/bin/python`), five invocations
  selecting five pairs each: exit 0. Exact argument arrays and exit codes:
  `outputs/RustBucket-e1-complete-report-commands.json` outside the repository.
- `.venv/bin/python bench/runner/recovery_campaign.py --campaign-id mac-recovery-v2-001 --dry-run`: exit 0; ten trials, at most 1,860 scheduled seconds plus preflight/verification.
- Fresh full-suite and report-suite logs above; raw independent audits and
  capacity decisions under `docs/evidence`. Earlier implementation/calibration
  history remains in `docs/evidence/progress-through-*.md`.
- Original parent interruption remains unexplained and explicitly reconciled;
  the original manifest and its missing final completion record remain immutable.
  Continuation timestamps disclose the multi-day gap.

## Blockers and next concrete step

Actual host AC was recognized at 100% charged before launch. The exact approved
29-file candidate was committed as `e09b560`; no baseline tags moved. Both fresh
preflights passed (286 checks plus 24 offline tests). CLI dispatch then failed
before creating a measurement directory. The original controller lacked a child
exit code in that failure path; its immutable error/log evidence is summarized in
`docs/evidence/recovery-v2-launch-001.json` and archived in delivery outputs.

The CLI registration and missing-manifest handling are corrected, with actual
CLI regression tests. Commands: `make test-bench` (21 tests) and
`.venv/bin/python -m unittest discover -s tests/report -v` (27 tests), both exit 0.
Logs: `work/recovery-v2-cli-fix-bench-tests.log` and
`work/recovery-v2-cli-fix-tests.log`. Dry-run for `mac-recovery-v2-002` also passed.
These are post-fix tooling checks; the full preflight preceded the CLI correction.

The user instructed “continue” after the CLI correction and need for a follow-up
checkpoint were explained. Next: create the follow-up local commit
`Register guarded recovery profile with runner CLI`, verify actual host AC, then
launch `mac-recovery-v2-002` under the pinned environment. The amended E3 campaign
and the follow-up checkpoint are authorized by the user's continuation instruction. Never reuse or modify the stopped `-001`
controller. No service measurement was performed by that failed launch.

After E3: independently audit, generate capacity/recovery timelines and complete
Phase 5 analysis. Then decide optional C and finish CI/documentation/reproduction.
All results remain exploratory Mac evidence: uncontrolled thermals/load, differing
native SQLite compile flags, sampled peaks, 1ms client timing and time gaps.
No migration recommendation, Linux performance result, or final-delivery pass is
claimed. Cargo audit was unavailable; dependency inventory is not clearance.

## Corrected launch

The user instructed “continue” after the CLI correction was explained. The exact
seven-file candidate was ZIP-verified and committed as `95eb702`; both baseline
tags are unchanged. Actual host AC was rechecked at 100% charged. The new
`mac-recovery-v2-002` controller is running with its full preflight; the failed
`-001` controller remains untouched. No measurement outcome is yet claimed.
Monitor its manifest and `work/recovery-v2-002-controller.log`.

## Between-pair AC stop and reviewed continuation

The corrected campaign completed eight valid/recovered trials and four matched
pairs, then stopped at its AC gate before pair five. No fifth-pair measurement
started. The actual host subsequently reported AC Power (71%, charging).
Independent audit of the eight completed runs passed; seven continuation checks
passed. `work/continue-recovery-v2.py` is a recorded orchestration wrapper that
invokes only the two original remaining commands, preserving the same profile,
pair ID, order, checkpoint and gates. It refuses other stop reasons, incomplete
pairs, changed hashes or incomplete audit coverage. No benchmark source changed.

The new controller directory is
`results/raw/mac-recovery-v2-002-continuation-001`; the original stopped controller
remains immutable. The wrapper and audit are copied into its artifacts, with
hashes recorded. Fresh full preflight runs before pair five; AC/source checks
remain required. `work/recovery-v2-continuation-controller.log` is the live log.
The pause and timestamps will remain disclosed in final analysis.
