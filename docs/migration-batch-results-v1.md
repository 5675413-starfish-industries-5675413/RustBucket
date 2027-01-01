# G6.12 · Where batching paid off in TypeDoc

**Keep TypeScript as the default.** Automatic routing passed the application
gate only on a deliberately demanding broken-link workload. A team that
regularly validates large sets of broken references has a reason to try a
pilot on its own documents. Clean renders, a single broken link and a typo
did not show enough benefit.

## Whole-process medians

Times in milliseconds include launching TypeDoc, the forked CLI, the preload
where selected, verification and loading of the native addon where used,
dispatch tracing, processing and output writes. Each cell has 20 observations.

| Job | Original TypeScript | Optimized JS | Scalar Rust | Eager batches | Auto |
| --- | ---: | ---: | ---: | ---: | ---: |
| All 96 links valid | 373.4 | 387.7 | 391.8 | 394.5 | 383.9 |
| One missing anchor | 411.7 | 397.0 | 399.1 | 396.0 | 390.6 |
| 96 missing anchors | 3,776.0 | 749.4 | 564.3 | 511.3 | 507.9 |
| Misspelled CLI option | 185.3 | 187.6 | 197.4 | 198.4 | 187.8 |

| Job | Auto / original | Wins | Auto / optimized JS | Wins |
| --- | ---: | ---: | ---: | ---: |
| All valid | 1.032 | 4/20 | 0.986 | 13/20 |
| One missing | 0.951 | 19/20 | 0.981 | 14/20 |
| 96 missing | 0.136 | 20/20 | 0.677 | 20/20 |
| Typo | 1.010 | 5/20 | 1.000 | 9/20 |

Ratios are medians of paired elapsed times. Auto cut elapsed time by 86.4%
against the original and 32.3% against optimized JS on the stress job.
A large portion of the improvement came from changing the algorithm.
Both optimized versions use one distance row instead of two and avoid
computing unused cells.

## Boundary and loading effects

The generator found the repeated call to `editDistance` in `getSimilarValues`.
It kept suggestion grouping, tie ordering and error messages in TypeScript.
For each missing link, the renderer scored 491 anchor candidates. Batching
changed 47,136 individual native calls to 768 on the stress job. Auto won
20/20 blocks against scalar Rust at a paired median ratio of 0.895. Auto and
eager batches were close at 0.986 and 11/20 wins. This experiment does not
isolate the cost of one native call.

The automatic loader initialized only in the child on the one-missing and
96-missing workloads. It loaded no addon for the clean build or the typo.
For the typo, 222 candidate scores stayed on JS. The preload itself has a
cost. Skipping the addon did not make either of these light jobs faster
than the original at the paired median.

## Evidence and limits

The pinned TypeDoc 0.28.20 app processed generated documents with 490 headings
derived from 98 actual exports plus the reference heading. Exactly 96 links
were valid, one was broken or all were broken depending on the fixture.
The working set models reference validation under stress. It is not an
estimate of production link frequency. The typo is a separate invocation.

The CLI study used one warmup block and 20 measured blocks, with every arm
appearing four times in each position and every directed adjacent pair
appearing four times per job. One job qualified. The [protocol](migration-batch-v1.md)
requires both controls to clear the median, win-count and tail gates.
No production route changed. These local measurements used an Apple M4 Pro,
Node 26.13.1, Rust 1.100.0 and battery power. Thermals were uncontrolled.
There is no Linux, CPU or peak memory conclusion.

The independent Python check re-read 4,452 persisted files across 318 render
trees, checked every sitemap timestamp against its execution interval and
verified the full output and normalized diagnostic digests. All 693 upstream
source files matched the pinned archive after rollback. See the
[gate record](evidence/migration-batch-v1-gate.json) for exact commands,
file changes, pins, case counts and audit results.
