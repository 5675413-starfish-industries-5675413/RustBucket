# G6.15 application qualification

**Keep both applications on their original implementations by default.**
For repeated TypeDoc jobs with hundreds of headings and many broken
anchors, pilot the fixed Rust distance scorer alongside optimized JS.
The only job that qualified was a constructed stress case. No customer
traffic or deployment was involved.

## Held-out whole-process results

Each cell shows median elapsed milliseconds over 20 new Node processes.
Times include process startup, dispatch instrumentation where applicable,
application execution and writing the result. Reading back and checking the
files happened after exit. The [decision rules](migration-strategy-v1.md)
compare paired runs, so reported percentage changes can differ from a ratio
of displayed medians.

| Job | Original | JS control | Fixed Rust | Adaptive | Workload window | Selection |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| TypeDoc include tags | 470.52 | 469.83 | 486.97 | 489.03 | — | Original |
| TypeDoc anchor repair | 2,458.73 | 676.99 | 543.77 | 676.36 | 552.98 | Fixed pilot |
| SQL Formatter MySQL | 82.09 | 82.15 | 90.13 | 87.09 | — | Original |

The JS control for repair was a one-row distance implementation. It
accounts for most of the improvement over the original. The other controls
used the patched file with routing off. Fixed routing used the existing
cumulative distance threshold on repair and lazy native dispatch elsewhere.
Adaptive routing could stay in JS. Only repair generated enough eligible
work in the observation process to include the workload window.

The automatic selector locked the fastest eligible training strategy
before timing the separate validation input. For repair the fixed and
windowed training medians were 553.17 and 558.28 ms. Both passed validation.
The small gap does not establish a general advantage over windowing.
Fixed won 20 of 20 held-out comparisons against each of the original and
optimized JS. The median paired time reduction was 77.8% and 19.5%
respectively. None of the other jobs qualified in training.

### What the cost estimate covers

The adapters assume 1,000 future launches per job. No usage record
establishes that volume. For repair, measured setup was 42.82 seconds.
The selector estimates 23 launches to recover setup versus the original,
using the difference between the held-out medians. The training, validation
and warmup processes themselves took another 153.40 seconds for this job.
Counting those too raises the estimate to at least 103 launches. Against
an existing optimized JS implementation the margin is only about 133 ms
per launch. Neither estimate accounts for engineering, review, deployment,
rollback or future maintenance.

## Applications and verification

- [TypeDoc 0.28.20](https://github.com/TypeStrong/typedoc/tree/6d8c856bbb46b089371952981f113c3e318818fd)
  used the upstream `includeTagDedent.ts` and `includeTagMultipleRegions.ts`
  inputs for training and validation, respectively, with a generated
  tsconfig. The separate repair experiment used two disjoint groups of
  300 headings derived from upstream test titles. Each document contained
  40 deliberately invalid links and triggered 12,040 comparisons.
- [SQL Formatter 15.10.1](https://github.com/sql-formatter-org/sql-formatter/tree/ccbe8345ce1316cf3fb03ae6c76e1a9bdbabddc9)
  trained on 188 bytes of DDL from the upstream create-table tests and
  validated on a 17,020-byte query extracted from its performance fixture.
  The adapter read the literal expression without executing the fixture.
- The unchanged suites ran on original, patched with lazy native routing,
  and restored copies. Each stage passed 1,059 TypeDoc tests with four
  pending, plus 5,922 SQL Formatter tests with one skipped and 63 matched
  snapshots. Patched suites recorded 47 native dedents, 3,003 distance
  calls, 38,980 whitespace normalizations and 2,373 multiline checks.
- The two project bundles passed 649 differential cases. Three separate
  trim bindings passed 238 cases each. These trim patterns were exercised
  on a small fixture. Only dedent among the new patterns was tested in an
  upstream application.
- Independent Python replay checked 390 timed launches, 26 warmups,
  two observations and three restored launches. It verified 4,087 stored
  output files across these runs, including HTML, sitemap and SQL output.
  Only validated sitemap times and variable log paths or durations were
  normalized. The checker recomputed rankings, read dispatch traces and
  verified the restored copies against 693 TypeDoc source files and 219
  SQL Formatter archive files. The portable replay uses their inventories.
- A wrong pin and ten modified reports were rejected. A separate simulated
  failure in the patched verification stage restored the original source,
  leaving no success receipt or launch proposal.

## Reproduction and limits

The [gate record](evidence/migration-strategy-v1-gate.json) lists changed
files, commands, revisions, pins, timings and artifact hashes. The real
project adapters use disposable prebuilt copies and baseline receipts from
the earlier qualification stages. Start with the
[installed example](migration-strategy-v1.md) for a self-contained trial.
To replay the evidence, extract the evidence ZIP and run
`python3 check.py . ARCHIVES` there with the pinned upstream archives
named `typedoc.tgz` and `sql.tgz` in ARCHIVES. The ZIP stores test names
and outcomes, deduplicated files and redacted local launch paths. Never
apply a launch proposal from the ZIP.

These are exploratory results from an Apple M4 Pro running Darwin 25.6.0
and Node 26.13.1. Both runs recorded battery power. Thermals were
uncontrolled. The CLI trials used trusted project-specific adapters,
separate inputs and a small set of supported strategies. The selection
applies to those inputs and that environment. The original SQLite
comparison and its power requirements are unchanged. Before rollout,
repeat the qualification with representative project data, measured job
frequency and a controlled target host.
