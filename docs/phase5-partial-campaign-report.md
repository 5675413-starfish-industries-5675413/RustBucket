# Exploratory campaign: E1/E2 complete, E3 stopped

> Historical record. The completed campaign is documented in [Phase 5 results](phase5-results.md); current delivery status is in [progress](progress.md).

Phase 5 remains incomplete. This report covers `mac-exploratory-001` and its
separately recorded continuation at frozen benchmark checkpoint `ea34d09`.
There are 64 attempted trials: 50 valid E1 runs, 12 valid and one invalid E2 run,
and one invalid E3 run. Raw timestamps retain the November 18–27 UTC collection
dates and multi-day gaps. The original parent interruption remains unexplained;
its incomplete completion record was reconciled without editing the parent.

These are exploratory macOS 26.6.2 ARM64 results on host digest `690fad0c`.
Native SQLite compile flags differ, thermals/unrelated workstation load remain
uncontrolled, and peaks are sampled. This is not the planned canonical Linux
comparison or a measurement of pure language speed.

## Equal offered load: five independent pairs per profile

All 50 E1 runs passed validity, with zero failed HTTP requests and zero generator
drops. Each uses the matched seed/database/settings, 30-second warmup, 120-second
measurement and 30-second cooldown, with 200 ms process sampling. The numbers
below are medians of per-trial values; A/B means TypeScript/Rust.

| Profile | Offered requests/s | Pairs | Steady RSS MiB, A/B | POST p95 ms, A/B | GET p95 ms, A/B |
|---|---:|---:|---:|---:|---:|
| write-small | 20 | 5 | 106.36 / 9.23 | 2.00 / 2.00 | — / — |
| write-batched | 10 | 5 | 110.59 / 15.62 | 29.00 / 29.00 | — / — |
| read-filtered | 50 | 5 | 120.70 / 10.14 | — / — | 3.00 / 3.00 |
| mixed-80w-20r | 250 | 5 | 131.36 / 13.19 | 17.00 / 17.00 | 1.00 / 1.00 |
| mixed-20w-80r | 20 | 5 | 115.38 / 13.34 | 27.00 / 28.85 | 4.00 / 4.00 |

Rust has lower sampled steady RSS in these conditions. Successful p95 medians
match in four profiles; mixed-read POST p95 is slightly higher for Rust, with
per-trial dispersion retained. Client timings have 1 ms resolution. These five
repetitions do not establish statistical significance or a migration recommendation.
The CSV/JSON reports include ranges, idle/peak RSS, CPU, p50/p95/p99, successful
event throughput, request counts, errors, drops and source hashes. Missing
endpoint metrics are null, not zero.

Reports were regenerated from all raw runs, with independent persistence and
pair checks. CSV row counts, artifact hashes and SVG syntax passed. Both newly
completed mixed-profile figures were visually inspected; the other three
profiles had also been inspected in the earlier report generation.

## Capacity: confirmed tested bounds, incomplete relative ranking

The predeclared search stops each backend at its first invalid measurement or
SLO failure. Its last passing rate must pass four additional fresh confirmations.

| Backend | Confirmed offered requests/s | Passing trials at that rate | Search stop |
|---|---:|---:|---|
| TypeScript | 750 | 5 | Valid 1,000 requests/s trial failed 99% success SLO: 98.0025% |
| Rust | 500 | 5 | 750 requests/s measurement invalid: 65 generator drops |

All five candidate trials per backend had 100% HTTP success and passed the other
frozen SLO gates. TypeScript's 1,000 requests/s trial recorded 2,397 POST 429s
among 120,000 requests, zero drops and no 5xx. Rust's invalid 750 requests/s trial
started 89,935 of 90,000 requested iterations; it is retained and excluded from
valid capacity conclusions. Its acknowledgments nevertheless persisted exactly.

The Rust invalid measurement does **not** establish a backend capacity ceiling or
show that TypeScript has higher capacity. TypeScript's 750 pass / 1,000 SLO fail
brackets tested points only; the exact boundary was not searched. No post-hoc
fallback, retries, higher rates or threshold changes were used. Full decisions
and outcomes: `docs/evidence/campaign-001-capacity-summary.json`.

## Recovery failure and versioned remedy

The first E3 TypeScript trial sent 70,999 instead of 71,000 requests and stopped
collection. It had zero dropped iterations, 577 POST 429s, and 566,910 exact
persisted acknowledgments including warmup. No valid E3 pair exists. The old
recovery pilot cannot substitute for the five full campaign pairs.

A no-backend scheduler probe reproduced the shortfall. Three probes with an
extra second of zero-arrival executor headroom each produced exactly 71,000
iterations and zero drops. The new E3-only candidate preserves the original
120-second offered load and all thresholds. See
`docs/recovery-scheduler-amendment.md`. It requires a new authorized local
checkpoint, actual host AC, and ten fresh interleaved trials. No v2 backend measurements
have run; the launch update below records the CLI failure.

## Independent evidence and verification

The original 36-run audit checked 576 artifact hashes and 2,580,180 exact
acknowledged events. The new continuation audit checked 448 hashes across 28
runs; 26 valid databases matched 10,535,190 acknowledged events. Thus 62 valid
runs contain **13,115,370 independently matched acknowledgments**. Separate fresh
inspection of both invalid databases matched another 1,453,740, without changing
their invalid classification. All 64 databases therefore passed the recorded
persistence assertions; only 62 measurements qualify as valid.

Fresh `make verify test-bench` passed 286 checks plus builds/lint/format/spec/Clippy.
Separately, 24 audit/report/controller tests passed. The scheduler diagnostic
original correctly exited 99 on its exact-count threshold; three guarded probes
exited 0. These probes are not API performance measurements.

Key evidence:

- `docs/evidence/campaign-001-run-audit.json`
- `docs/evidence/continuation-001-audit-028.json`
- `docs/evidence/campaign-001-invalid-persistence.json`
- `docs/evidence/campaign-001-e1-complete-statistics.json`
- `docs/evidence/campaign-001-capacity-summary.json`
- `docs/evidence/recovery-scheduler-diagnostic.json`
- `docs/evidence/campaign-001-reconciliation.json` (historical interruption review)

Five delivery folders `RustBucket-e1-complete-PROFILE` contain report.json,
trials.csv, PNG/SVG and provenance.json. Exact report command arrays/exit codes
are in `RustBucket-e1-complete-report-commands.json`. Older partial reports remain
historical artifacts, not the current complete E1 selection.

The original raw ZIP remains unchanged. The new continuation raw ZIP contains
29 directories and 517 files. Every archived entry and source file was SHA-256
verified. Archive metadata is in `docs/evidence/continuation-001-archive.json`;
bulk raw files and personal local paths remain outside Git.

## Remaining gates

Run and independently review the amended E3 experiment; finish capacity/recovery
figures and Phase 5 analysis; decide optional optimization; then finish CI,
final report, AI workflow, clean-checkout reproduction and claims audit. Actual host AC was recognized for the amended launch; the user's AC requirement
remains mandatory. No pushes or deployment occurred.

## Guarded campaign launch update

The user authorized the prepared checkpoint/campaign; commit `e09b560` was created
and actual host AC recognized. `mac-recovery-v2-001` passed both preflights but
failed before starting a service because the shared runner CLI did not list the
new profile. This is a controller launch failure, not another measured trial.
The CLI correction and failure diagnostics are tested: 21 benchmark-tool and
27 offline checks pass. The user instructed “continue”; create the follow-up checkpoint before launching
`mac-recovery-v2-002`. The old controller record is preserved; see
`docs/evidence/recovery-v2-launch-001.json`. No source history was rewritten.
