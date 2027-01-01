# TypeDoc whole-application decision

**Keep TypeScript for the three measured jobs.** Both generated replacements
were correct on the checked domain. Shipping them would introduce two native
addons without a measured application benefit. The previous scorer also failed
the application gate, including on its target diagnostic.

## Fresh-process measurements

Each time is the median in milliseconds of 12 launches of TypeDoc's actual
`bin/typedoc`. The generated arm enables both replacements. The scorer arm runs
the earlier handwritten Rust implementation on a separate copy.

| Workload | Original | Patch off | Generated Rust | Prior Rust scorer |
| --- | ---: | ---: | ---: | ---: |
| API documentation, 288 pages | 1,635.89 | 1,626.66 | 1,725.99 | 1,636.40 |
| Include-region documentation, 8 pages | 406.16 | 398.62 | 424.05 | 424.12 |
| Misspelled option with suggestions | 192.70 | 191.97 | 205.58 | 210.59 |

| Workload | Generated / original | Generated wins | Scorer / original | Scorer wins |
| --- | ---: | ---: | ---: | ---: |
| API | 1.056 | 0/12 | 0.996 | 7/12 |
| Include | 1.052 | 0/12 | 1.052 | 1/12 |
| Misspelling | 1.073 | 1/12 | 1.087 | 0/12 |

Ratios are medians of paired ratios. The gate requires at least 10 wins,
a ratio of 0.90 or lower and a maximum-time ratio no higher than 1.05 on
every workload. Neither enabled arm reached this threshold. The
[prior study](migration-orchestration-v1.md) measured the scorer in isolation.
Here the child process made four scoring batches for the misspelling, yet
the overall command took longer. Do not infer the exact cost of a native
call from this experiment.

## What executed

The [generator](migration-implementation-v1.md) derived two Rust functions
from TypeDoc's actual TypeScript. The HTML table and the regular-expression
replacement string use different lowering rules. The generated tests checked
672 HTML cases and 843 regex cases against the original compiled exports and
the native releases. The upstream suite exercised 56 HTML and 19 regex calls.
The API render used 130,585 native HTML calls per invocation, with no regex
calls. The include fixture used 374 HTML calls and one regex call. Neither
generated component ran on the typo path, which still loaded both addons.

All four upstream suite executions had the same 1,059 passes, four inherited
pending tests and zero failures. TypeDoc's test sources remained unchanged.
The probe also exercised fallback on oversized inputs and unpaired surrogates,
failed activation, propagated native failure, live disable and cold rollback.
The independent checker verified 693 restored source files and 16,748
persisted output files across 106 trees, including the warmup and rollback
runs. All sitemap timestamps were checked against launch intervals.

## Scope and next experiment

These are exploratory measurements on an Apple M4 Pro, macOS arm64, Node
26.13.1 and Rust 1.100.0 on battery power. The campaign includes preload,
integrity verification, dispatch tracing and writes. The HTML build follows
TypeDoc's own configuration with type checking skipped. The study does not
isolate startup or conversion costs. It excludes long-lived processes and
other hardware. Test lazy loading or a coarser, batched boundary only when
an actual workload profile supports the added maintenance cost.

The [gate record](evidence/migration-implementation-v1-gate.json) gives the
pins, exact file delta, reproduction commands and preserved limitations.
