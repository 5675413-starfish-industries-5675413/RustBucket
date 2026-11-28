# Phase 5: verified exploratory A/B results

**Gate: PASS for the user-authorized exploratory Mac campaign.** This does not
establish a canonical Linux result, a capacity winner, or final repository delivery.
E1 and E3 have five matched independent pairs per profile; E2 followed its frozen
search/stop/confirmation rules and has an inconclusive relative capacity result.

## Evidence and environment

- Apple M4 Pro, 14 logical cores, 48 GiB RAM; macOS 26.6.2 ARM64; host digest
  prefix `690fad0c`. Node 26.13.1, Rust 1.100.0, k6 2.4.0, Python 3.15.2,
  psutil 7.2.2. Both native service SQLite versions are 3.54.1; compile flags differ.
- TypeScript baseline `041d5ea`; equivalent Rust baseline `8d3aa36`. Service,
  schema, shared assertions and baseline tags remain unchanged. E1/E2 used
  recorder checkpoint `ea34d09`; guarded E3 used `95eb702`.
- E1 ran on recorded UTC dates November 18, 20 and 26, 2026; E2 on November 26;
  E3 v2 on November 27–28. Local client date at review: November 27. Multi-day and
  between-trial gaps are preserved rather than presented as continuous collection.
- Every selected E1/E3 pair passed raw-input sequence, configuration, binary,
  native storage and independent persisted-data matching. All start/end power
  readings used by valid runs matched AC. This is not continuous power or thermal
  control; charging state and workstation load can vary.
- **74 measured attempts: 72 valid, two invalid retained.** Valid-run audits matched
  **18,413,260 acknowledged events**. Separate invalid-run DB inspections matched
  another 1,453,740 without repairing measurement validity. The failed CLI launch
  is a controller failure, not an extra measured trial.

## E1: equal offered load

Numbers are medians of five independent per-trial values. RSS is whole-process
resident memory including workers, not language heap size. Percent difference is
`100*(Rust - TypeScript)/TypeScript`; negative RSS values mean less sampled memory.
All E1 runs had zero failed HTTP requests and zero generator drops.

| Profile | Offered requests/s | Steady RSS MiB A/B | RSS difference | POST p95 ms A/B | GET p95 ms A/B |
|---|---:|---:|---:|---:|---:|
| write-small | 20 | 106.36 / 9.23 | -91.32% | 2.00 / 2.00 | — |
| write-batched | 10 | 110.59 / 15.62 | -85.87% | 29.00 / 29.00 | — |
| read-filtered | 50 | 120.70 / 10.14 | -91.60% | — | 3.00 / 3.00 |
| mixed-80w-20r | 250 | 131.36 / 13.19 | -89.96% | 17.00 / 17.00 | 1.00 / 1.00 |
| mixed-20w-80r | 20 | 115.38 / 13.34 | -88.43% | 27.00 / 28.85 | 4.00 / 4.00 |

The median absolute RSS reduction is 94.96–118.17 MiB across these profiles.
The successful-latency medians mostly match; Rust's mixed-read POST p95 median is
higher. Ranges, per-trial values and complete p50/p95/p99 metrics are retained.
Five repeats do not establish statistical significance, and equal offered load
below saturation does not establish a capacity advantage.

![Idle, steady and sampled peak RSS](figures/equal-load-memory.png)
![Successful latency distributions across trials](figures/equal-load-latency.png)

Per-profile CPU, successful event throughput and non-success figures are also
under `docs/figures/equal-load-PROFILE.png`. Full CSV/JSON data and provenance are
in the five `RustBucket-e1-complete-PROFILE` output directories and
`RustBucket-equal-load-overview-002`. Missing endpoint metrics are null, not zero.
A reported 0 ms latency means below the client's 1 ms resolution, not zero latency.

## E2: capacity bounds, not a ranking

The frozen SLO requires at least 99% HTTP success, successful POST p95 <500 ms,
GET p95 <250 ms, no unexpected 5xx/statuses, sampled service RSS ≤512 MiB, zero
acknowledged-event loss and valid generator measurements. Search stops each
backend at its first invalid measurement or SLO failure; its last passing rate
needs four fresh confirmations with no fallback selection after failed confirmation.

| Backend | Confirmed tested rate | Passing trials at that rate | Search stop |
|---|---:|---:|---|
| TypeScript | 750 requests/s | 5 | Valid 1,000 requests/s trial: 98.0025% HTTP success, below SLO |
| Rust | 500 requests/s | 5 | Invalid 750 requests/s measurement: 65 generator drops |

All five candidate trials for each backend had 100% HTTP success and passed the
other SLO gates. Rust's invalid 750 run does not identify its service ceiling.
TypeScript's tested pass/fail points do not identify its exact ceiling either.
The invalid observation is visible in gray and excluded from valid capacity claims.

![Capacity search and confirmations, including invalid evidence](figures/capacity.png)

## E3: overload and recovery

The versioned guard changes only executor deadline headroom; the offered load is
still 120 seconds and 71,000 requests. The original 70,999-request failure remains
invalid. See [the amendment](recovery-scheduler-amendment.md).

All ten new runs sent exactly 71,000 measured requests with zero drops. Both
backends showed overload rejections and met recovery criteria from the first
5-second bin of the low-load tail through its end. The numerical classifier result
is 0 seconds at 5-second resolution; it does not prove instantaneous recovery.
All 5,297,890 acknowledged events including warmup matched persisted rows exactly.
No measured timeouts/network errors or 5xx occurred; non-success outcomes were 429s.

| Metric | TypeScript: median [min, max] | Rust: median [min, max] |
|---|---:|---:|
| Peak sampled RSS, MiB | 207.03 [206.83, 209.22] | 23.34 [22.16, 26.23] |
| Non-success HTTP outcomes, % | 3.47 [2.88, 9.22] | 7.15 [3.61, 10.65] |
| Maximum rolling 5s generator CPU, cores | 0.557 [0.555, 0.561] | 0.544 [0.537, 0.558] |

Rust's median rejection percentage was higher in this overload experiment, with
wide overlapping ranges. Lower RSS alone is not a throughput win when accepted
work differs. The matched, zero-failure E1 experiments are the primary memory
comparison. No pooled-request confidence interval or universal performance
ranking is claimed.

![Overload and recovery timelines](figures/recovery-timeline.png)

Ten endpoint requests (one per run) began just after 120 seconds due to dispatch
jitter. They remain in full-run totals and persistence checks; the unchanged
5-second analysis bins exclude starts at/after the endpoint. The configured
zero-arrival deadline guard adds no requests. The diagram states this explicitly.

## Interruptions, checks and artifacts

The original E1 controller's missing completion record was independently
reconciled; its cause remains unknown. The first E3 v2 launch failed CLI dispatch
before any measurement; its logs remain preserved. Checkpoint `95eb702` registered
the profile and added real CLI regression coverage. The corrected E3 controller
stopped at its AC gate between pairs four and five. Eight valid runs were audited,
then a separately recorded continuation executed only the two remaining frozen
commands after AC returned and a fresh full preflight passed. No failed measured
trial was silently retried, overwritten or relabeled.

Verification: the final continuation's `make verify test-bench` passed **286**
checks (265 service/schema/harness/interop plus 21 benchmark-tool checks), along
with builds, OpenAPI, lint, formatting and Clippy. Its offline suite passed 27
checks. Reporting work subsequently passed **35** offline tests. Seven separate
continuation checks passed before the final two trials. The unchanged contract
suite contains 117 checks per backend.

Commands actually executed include the independent audit CLI; the three report
CLIs (`report-capacity-campaign.py`, `report-recovery-campaign.py`,
`report-equal-load-overview.py`); `python -m unittest discover -s tests/report -v`;
and frozen-service/source/tag checks. Exact report arguments and exit codes are
in `outputs/RustBucket-phase5-report-commands.json` outside the repository.
Output checks verified artifact hashes, CSV counts (13 capacity trials, 10 recovery
trials, 240 recovery bins, 55 E1 comparison rows), SVG syntax, and rendered figures.

Reviewed summaries: [complete evidence](evidence/phase5-complete-summary.json),
[E1 comparisons](evidence/equal-load-comparison.json),
[E3 independent audit](evidence/recovery-v2-complete-audit.json), and
[raw archive metadata](evidence/recovery-v2-archive.json). The E3 raw archive has
13 directories/201 files; every archived entry and source file matched its hash.
Raw databases/ledgers and local paths remain outside Git.

The new analysis sources are `scripts/report-capacity-campaign.py`,
`scripts/report-recovery-campaign.py`, `scripts/report-equal-load-overview.py`,
and `tests/report/test_campaign_reports.py`; summaries, figures and progress
records accompany them. No service or frozen contract changes were needed.

## Next gate

Optional optimization C is explicitly **not run**: the equivalent stacks already
show a memory difference, while capacity ranking remains censored and Mac thermal/
load variation remains uncontrolled. Additional tuning would complicate the
reference without resolving those measurement limits. Preserve B and prioritize
controlled-host follow-up over speculative optimization.

Proceed to Phase 7: update truthful README/methodology/migration/limitations,
finish final report and AI workflow, add correctness-only CI, validate clean-source
setup/demo/restart/smoke/report reproduction, and audit all claims. The default
full-campaign reproduction command must incorporate the guarded E3 profile;
the historical v1 controller still describes the retained failed protocol.
