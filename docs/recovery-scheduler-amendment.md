# E3 scheduler amendment, version 2

Status: authorized and committed at `e09b560`; first launch failed CLI dispatch
after passing preflight. The tested registration correction is authorized for a follow-up checkpoint. The v1 E3 trial remains invalid and is excluded from valid comparisons.

## Observed failure and diagnosis

`mac-exploratory-001-e3-01-typescript` recorded 70,999 measured requests instead of
71,000, zero generator drops, and exactly persisted acknowledgments. The strict
count gate stopped collection. Separate database inspection verified all 566,910
acknowledged events, plus integrity and rejected-row absence; this does not turn
an invalid measurement into a valid one.

The actual pinned generator reports k6 v2.4.0, commit `dd9395906d`, Go 1.26.11,
darwin/arm64. Its [pinned scheduler source](https://github.com/grafana/k6/blob/dd9395906d/lib/executor/ramping_arrival_rate.go)
calculates the final arrival at 120 seconds for this integer-area schedule.
The executor establishes its duration context before initializing VUs and starts
its arrival clock afterward. Dispatch waits race the duration context, so the
last scheduled arrival can be canceled without incrementing `dropped_iterations`.
The source and observed endpoint timing support this explanation.

A scheduler-only probe with 256 VUs and **no HTTP, service or database** reproduced
70,999 iterations, zero drops, exit 99 from its exact-count threshold. The final
observed iteration was index 70,998 at 119,954 ms. Adding the zero-rate guard
produced 71,000 iterations, zero drops, exit 0; index 70,999 ran at 120,003 ms.
Probe execution was on battery and alongside offline verification; it establishes
scheduler counts only, not timing quality, throughput or backend performance.
Raw logs, command arrays, summaries and hashes are in the separate diagnostic
archive. Three guarded probes each passed 71,000 iterations and zero drops. Repeated
probes are recorded individually, without replacing failures. Summary:
`docs/evidence/recovery-scheduler-diagnostic.json`.

## Versioned change

`bench/workloads/recovery-final-v2.json` copies the original profile, then appends
an instantaneous transition to zero arrivals and one second at zero arrivals.
The mathematical offered-load integral remains **71,000**. The configured executor
deadline becomes 121 seconds, while the offered-load/analysis window remains
120 seconds. k6 may finish once the last scheduled iteration completes, so this
is deadline headroom, not a guaranteed extra second of measured work. Existing
client offsets retain startup and dispatch jitter rather than hiding it.

The 20 → 1,000 → 20 requests/s curve, original stage lengths, 256 VUs, payloads,
seed, seed database, 30-second recovery tail, 5-second bins, 10-second sustained
recovery, latency limits, zero-drop and exact-count gates are unchanged. The last
boundary request retains its actual recorded offset; the existing binning and
predeclared per-bin minimum are unchanged. No tolerance was added to the total
request count. The workload JS, measurement/persistence logic and classifier are unchanged.
The runner CLI allowlist and ramp-option restriction list must include
`recovery-final-v2`; that follow-up correction is now tested.

The new profile name generates distinct request IDs. Both backends get identical
IDs and payloads within each new pair. Old E3 pilots/failures are not pooled with
v2. E1/E2 use their original settings and remain independent experiments.

## Execution and safeguards

`bench/experiments/mac-recovery-v2.json` records the amendment, baseline SHAs,
stopped continuation hash, unchanged SLO and AC requirement. The new
`bench/runner/recovery_campaign.py`:

- requires committed benchmark settings, unchanged tags, original host/build/SQLite
  invariants, AC before each trial, and temporary idle-sleep prevention;
- runs the full correctness/benchmark suite and offline report/controller tests;
- runs five new pairs, AB/BA/AB/BA/AB, with no automatic retry;
- retains every result, performs independent pair/persistence reviews, and stops
  on invalid measurement or insufficient generator headroom;
- records failure to recover or absence of overload as outcomes, never as a reason
  to tune or replace a trial; collection completion still requires final review.

Validate the prepared schedule:

```sh
.venv/bin/python bench/runner/recovery_campaign.py --campaign-id mac-recovery-v2-002 --dry-run
```

After the new local checkpoint is explicitly authorized/created and actual host
AC is recognized:

```sh
.venv/bin/python bench/runner/recovery_campaign.py --campaign-id mac-recovery-v2-002
```

Ten trials have at most 1,860 scheduled seconds, plus correctness preflight,
startup, response completion and independent verification. The original stopped
campaign is not resumed. Reusing the new campaign ID after any start is refused.
The user instructed “continue” after the concrete checkpoint/campaign approval
request. The verified candidate was committed at `e09b560`, actual host AC was
recognized, and `mac-recovery-v2-001` was launched. Both preflights passed, then
the runner CLI rejected the unregistered profile before creating a measurement
directory. The controller and logs remain immutable. No backend trial ran.

The follow-up correction registers the profile, applies the existing ramp-option
restrictions, and records a nonzero child exit/missing-manifest failure clearly.
Actual CLI tests for both variants now reach the deliberate missing-tool gate;
invalid rate/capacity/calibration overrides are rejected before creating output.
All 21 benchmark-tool tests and 27 offline tests pass after the correction. The
new launch will use `mac-recovery-v2-002` after its follow-up checkpoint. The user instructed “continue” after the
correction and need for that checkpoint were explained.
