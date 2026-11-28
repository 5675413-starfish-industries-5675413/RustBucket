# Exploratory Mac pilot — no migration verdict

> Historical record. The completed campaign is documented in [Phase 5 results](phase5-results.md); current delivery status is in [progress](progress.md).

The question is whether the equivalent Rust stack changes resource cost while
preserving the frozen TypeScript API, persistence and admission behavior. Both
implementations pass the shared correctness suite. These measurements are local
pilot evidence, not a completed Phase 5 campaign.

A: `041d5eaed0c1330e7dcde175afb576dc90ef49f0`.
B: `8d3aa36d30137a3dde5ec7de3c352c96a36438ed`.
User explicitly selected exploratory Mac measurements. The final Linux campaign
has not run. SQLite is 3.54.1 on both sides with matching runtime settings but
different compile options. Host load/thermals are uncontrolled.

## One full-duration matched pair

Run IDs: `matched-full-pilot-001-01-typescript` and
`matched-full-pilot-001-01-rust`, sequential A then B. Both used the same fixture,
fresh empty database hash, pair ID, actual request sequence, profile and runner
files. Offered load: 20 requests/s, one event/request, 30s warmup, 120s measure,
30s cooldown. Each persisted all 3,000 acknowledged events exactly; no errors or
generator drops. Successful latency has 1ms resolution. There is only **one
independent trial per implementation**; no dispersion estimate is available.

| Metric | TypeScript A | Rust B |
|---|---:|---:|
| Measured successful POST requests | 2400 | 2400 |
| Committed events/s | 20.0 | 20.0 |
| Median process RSS (MiB) | 106.359 | 9.188 |
| CPU (cores equivalent) | 0.0338 | 0.0279 |
| Successful POST p95 (ms) | 3.0 | 3.0 |
| Successful POST p99 (ms) | 4.01 | 5.0 |

![Single-pair exploratory metrics](evidence/pilot-figures/pair-summary.png)

The RSS timeline uses separately labeled vertical scales; inspect absolute
values rather than comparing slopes visually. Sampled peak may miss transients.

![Single-pair RSS timeline](evidence/pilot-figures/rss-timeline.png)

The lower observed Rust RSS is a pilot observation at this load. It does not
establish sustainable capacity, a stable effect across workloads, or a reason
to migrate. Equal throughput here follows the deliberately low offered rate.

## Invalid high-load calibration

The preliminary ramp offered 20→1,000→20 requests/s with 80% writes, batch size
10 and 100k seed rows. A completed 46,500 measured requests with zero generator
drops, but generator CPU averaged 0.870 cores, exceeding the predeclared <0.8
headroom gate. B completed 42,832 measured requests, with 3,668 dropped
iterations, generator CPU 0.826 cores and a maximum sampling gap of 5.117s.
Both runs remain **invalid**. Different actual inputs and inadequate measurement
headroom prohibit a performance comparison. Do not turn their rejection counts
or successful-only latencies into a capacity ranking.

Independent inspection still confirmed all 374,050 A and 330,390 B acknowledged
events exactly, all seed rows, and absence of rejected rows. That persistence
result does not rescue benchmark validity. Raw evidence remains under
`results/raw/overload-pilot-{a,b}-001`; summaries and invalid reasons are in
[evidence](evidence/phase5-overload-invalid.json).

## Reproduction and remaining gate

`make test-bench` passes 13 measurement-tool checks. `make verify` now runs both
implementations and passes 265 checks plus format/lint/build/spec validation.
See [the benchmark commands](../bench/README.md) to rerun and regenerate plots.
The pair reports rehash raw files, recompute inputs/metrics, and independently
reopen the persisted databases before accepting a comparison.

Next: establish a valid generator/sampler envelope with lower-rate calibration
and a sustained low-load recovery tail; commit the selected workloads/SLO before
replicated trials. At least five independent trials per implementation/profile,
capacity and recovery experiments, and full figures remain outstanding. The
old failed runs will not be relabeled after changing calibration. Rust tuning C
and a migration recommendation remain deferred.
