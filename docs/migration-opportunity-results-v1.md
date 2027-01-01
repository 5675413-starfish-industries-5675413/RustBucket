# G6.9 · What the profiler found

The [opportunity CLI](migration-opportunity-v1.md) found the measurements
below **without target names**. The first pass used empty target lists.
Each project supplied a deterministic workload and an independently computed
expected result. Only after ranking did a second profile receive the reviewed
benchmark fixtures. Both profiles selected the same first eligible function
in each project. The tool generated the adapters and plans and linked their
G6.8 results to the corresponding profiles.

## Readings · keep the original TypeScript implementation

The driver called `original.ts:2 summarize` 200,000 times on two sizes of
prepared input. The function accounted for 95.76% of sampled stacks and
56.89% of leaf samples. Its estimated inclusive time budget was **0.848 µs
per invocation**. A one-number verified binding round trip cost 0.965 µs
at the median, already above that budget. Combining independent invocations
into groups of 64 reduced the numeric proxy from 193.0 to 41.6 ms over
the whole workload.

That proxy gave a reason to test batching. It does not price real objects.
The actual job parses a JSON string, filters readings and returns selected
records plus a total. Its native strategy groups **readings inside each job**.
The calibration groups **hypothetical calls**. These are different operations.

| Job | Direct TS | Rust, 64 readings per call | Paired Rust / TS | Rust wins |
| --- | ---: | ---: | ---: | ---: |
| 65 readings | 6.17 µs | 71.35 µs | 11.60× | 0/12 |
| 1,025 readings | 85.72 µs | 796.71 µs | 9.45× | 0/12 |

Optimized TypeScript reduced paired median elapsed time by 4.7% and 4.1%.
Neither reached the 10% screen. The earlier [G6.8 result](migration-decision-results-v1.md)
had one primary workload above that threshold. These exploratory series
are separate. Neither supports switching to this Rust integration.

## JSON Server · optimize the TypeScript predicate

Across 120 range and nested query jobs the application filter adapter
`adapter.mjs:4 original` accounted for 96.45% inclusive samples and 1.01%
self samples. Its child `matches-where.js:16 matchesWhere` accounted for
75.59% inclusive and 60.99% self. The percentages overlap. The predicate
ran 2,799,960 times including recursive calls. Its 0.118 µs estimated
per-call budget was far below the scalar proxy of 0.939 µs.

The predicate takes two arguments, so the tool withheld a direct adapter
and instead proposed the existing one-request filter boundary. The
generated plan measured the original filter against a TypeScript variant
that prepares the predicate once per query. No native port was configured.

| Filter across 10,000 rows | Original | Optimized | Paired time reduction | Wins |
| --- | ---: | ---: | ---: | ---: |
| Range | 1.360 ms | 0.336 ms | 75.3% | 12/12 |
| Nested | 4.899 ms | 0.621 ms | 87.3% | 12/12 |

Both cleared the CPU, tail and memory limits. Recheck the optimized filter
in the host application before a rollout. The rows cover the filter and
ID projection. They exclude HTTP and persistence. This is a focused staging
copy of the previously qualified JSON Server build, not a full repository scan.

## Verification and limits

- Three V8 profiles and a separate precise coverage run per pass. The two
  unlabeled passes captured 836 and 2,075 samples. The two reviewed passes
  captured 921 and 2,047. A separate Python implementation reconstructed
  ancestor attribution, coverage counts, rankings, budgets and proxy costs.
- The two generated comparisons used 96 fresh launches, 49,920 timed jobs,
  independent expected outputs, ownership checks and rollback. The fresh
  package's additional readings run is separate. All accepted receipts
  and checksums appear in the [gate record](evidence/migration-opportunity-v1-gate.json).
- Medians are per-process medians aggregated across blocks. Ratios compare
  routes inside matched blocks before aggregation. This was one Apple M4 Pro
  on battery, 54% to 53%, without controlled thermals. No thermal warning was
  reported. A prior attempt timed out in calibration after a long host clock
  gap. It was discarded. The fresh commands inhibited idle sleep during
  execution. Local development and installation checks are excluded from
  the figures.
- Assessment is limited to the observed paths. Each supplied project exposed
  one eligible hot export. Relative ordering among multiple eligible exports
  was also checked with deterministic stack fixtures. The examples do not
  establish a ranking for unrelated applications or production traffic.

## Reproduce

First follow the [opportunity example](migration-opportunity-v1.md) for readings.
For JSON Server, start with the [G6.2 comparison](migration-performance-v1.md)
and use the [G6.8 preparation script](migration-decision-results-v1.md) to
create a pinned filter project. Reuse the calibration directory.

```sh
node qualification/decision/json-server.mjs work/compare-01 work/query-project-01
node qualification/opportunity/verify.mjs filter work/query-project-01 work/device-study-01/calibration work/device-study-01/filter
```

After extracting the separate evidence archive, use trusted pins from the gate
record. Run the following commands from the checkout with the harness built.
The example assumes `BASE` points to the extracted readings or filter folder.

```sh
node distribution/opportunity/cli.mjs audit "$BASE/profile" "$PROFILE_PIN"
python3 qualification/opportunity/crosscheck.py "$BASE/profile" "$PROFILE_PIN"
node distribution/opportunity/cli.mjs link "$BASE/profile" "$PROFILE_PIN" "$ID" "$BASE/check/evidence" "$DECISION_PIN"
python3 qualification/decision/crosscheck.py "$BASE/check/evidence" "$DECISION_PIN"
```
