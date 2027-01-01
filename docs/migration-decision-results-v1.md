# G6.8 · Two migration decisions

The [same CLI](migration-decision-v1.md) evaluated two projects. The first
project has a generated Rust addon. The second uses a pinned application
component and an optimized TypeScript implementation. Both runs are exploratory.
Their times apply to these specific jobs and boundaries.

## Readings · investigate preparation, keep TypeScript active

The job parses a JSON string, selects active readings above a threshold and
returns an ordered selection and integer total. The baseline spent about
87–89% of measured stage time in preparation. Improving the kernel alone
has limited impact on the job. Profile the JSON input path before investing
in a native rewrite.

| Job | Direct TS | Optimized TS | Rust per item | Rust width 64 | Calls at width 64 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 65 readings | 6.65 µs | 5.71 µs | 150.62 µs | 72.25 µs | 2 |
| 1,025 readings | 82.64 µs | 80.51 µs | 2,016.39 µs | 809.81 µs | 17 |

Optimized TypeScript reduced paired median time by 11.75% and 6.06%.
Only the first workload met the minimum improvement. The tool returned
`investigate`. Both native widths lost every pair against both direct
TypeScript implementations on both workloads.

Batching reduced median paired Rust time by 51.9% and 59.3% relative to
per-item Rust. The same-width TypeScript wrapper took 5.97× and 5.19× the
original job time. Rust took 1.87× and 1.83× the wrapped time. The measured
gap includes splitting, validation, conversion, native work and merging.
A faster binding strategy still needs to beat the direct implementation.

## JSON Server · optimize TypeScript

The second project isolates two 10,000-row filter jobs from the
[G6.2 comparison](migration-performance-v1.md). It uses checksum-pinned
compiled code from the previously qualified application and independently
expected ordered IDs. Preparing the predicate once per query won 12 of 12
pairs on each workload. It cleared the p95, CPU and RSS limits. The tool
returned `optimize-typescript`.

| Query | Original TS | Planned TS | Reduction in paired time | Original component share |
| --- | ---: | ---: | ---: | ---: |
| Range | 1.330 ms | 0.290 ms | 78.69% | 97.7% |
| Nested | 5.016 ms | 0.632 ms | 87.35% | 99.1% |

Filtering dominated the probes. Validate the prepared predicate in the host
application before rollout. This run covers filtering and extracting IDs.
It excludes HTTP, storage and native bindings.

## Evidence and limits

The Apple M4 Pro host ran macOS arm64, Node 26.13.1 and Rust 1.100.0.
The collection shell reported battery power, 60% to 59%, with no reported
thermal warning. Thermals and background activity remained uncontrolled.
Development runs in a sandbox that reported a different power source are
excluded. An early host run stopped with an invalid stage probe after 63
launches. The initial implementation unnecessarily timed optional identity
stages. The revised protocol records absent stages explicitly and rejects
missing or nonpositive measurements for implemented ones. All accepted
measurements came from new series.

The delivery runs total 96 process launches and 49,920 timed jobs across
12 matched blocks per project. Each table entry is a median of launch
medians. Percentages and factors use within-block ratios. The CLI checks
every output, counter and rollback. A separate Python implementation
recalculated the numbers and decisions. The fresh package's additional
72-launch readings run agreed on the decision and is excluded from both
tables. Raw inputs are synthetic, including deliberately partial chunks.
No application route or service setting changed.

## Reproduce

Use the [decision guide](migration-decision-v1.md) for the readings example.
For the second project, start with a completed G6.2 comparison directory
using the same pinned build. The setup script verifies the three compiled
files and the filter oracle before creating a fresh project.

```sh
node qualification/decision/json-server.mjs work/compare-01 work/query-project-01
make migration-decision MIGRATION_DECISION_PLAN=work/query-project-01/plan.json MIGRATION_DECISION=work/query-review-01
```

To audit the separate evidence archive, extract it into an empty directory
and use the corresponding trusted index hash from the
[delivery record](evidence/migration-decision-v1-gate.json). Replace
`native-final` with `filter-final` or `installed` and change the pin to
verify the other series.

```sh
make migration-decision-audit MIGRATION_DECISION=work/evidence-01/native-final MIGRATION_DECISION_PIN="$PIN"
python3 qualification/decision/crosscheck.py work/evidence-01/native-final "$PIN"
```
