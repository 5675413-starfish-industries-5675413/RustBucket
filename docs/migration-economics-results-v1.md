# G6.16 workload and cost rehearsal

**Keep the originals for all three workloads.** The qualification and
cost tools ran locally. Production demand, target-host performance and
financial return remain unverified. The [gate record](evidence/migration-economics-v1-gate.json)
lists files, commands, versions and hashes. The [usage guide](migration-economics-v1.md)
explains the gates, opt-in flags and cost inputs.

## Application measurements

The G6.15 adapters ran again on independent working and reference copies of
TypeDoc 0.28.20 and SQL Formatter 15.10.1. The candidate hashes matched G6.15.
Each strategy used ten training blocks and twenty validation blocks with
separate fixtures. The table shows validation medians in milliseconds from
this new run. The timing selector locked its decision before validation.

| Job | Original | JS control | Fixed Rust | Adaptive | Workload window | Timing choice | Economic choice |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| TypeDoc includes | 482.97 | 486.25 | 500.96 | 501.52 | — | Original | Original |
| TypeDoc anchor repair | 2,461.08 | 680.14 | 546.68 | 677.68 | 545.08 | Window | Original |
| SQL Formatter MySQL | 82.87 | 82.75 | 91.38 | 90.14 | — | Original | Original |

The include and MySQL fixtures come from the upstream applications.
Anchor repair is a constructed stress case using 300 headings and 40
broken links. Its JS comparator uses a one-row distance scorer. The
remaining controls use patched code with native dispatch off. In this run
the window won training at 531.15 ms against fixed at 544.67 ms. Their
validation medians differed by 1.60 ms. The [prior run](migration-strategy-results-v1.md)
favored fixed. The ordering is too close to guide general adoption.

Original, patched and restored suites each passed 1,059 TypeDoc tests
(four pending) and 5,922 SQL Formatter tests (one skipped, 63 matched
snapshots). Python replay checked 390 timed launches, 26 warmups, two
observations, three rollback launches, 4,087 persisted outputs and 912
upstream files. It also checked 611 TypeDoc and 285 SQL environment
readings.

## What capture established

The rehearsal explicitly wrapped three MySQL, two include and one repair
command on the restored originals. All six exited successfully. The
counter windows lasted 626 ms and 3,914 ms respectively for SQL Formatter
and TypeDoc. The Python checker verified the closed databases, replayed
the aggregate summaries and matched all 43 output files to the held-out
results. The separate test harness retained example outputs. The counter
itself retained aggregate counts and elapsed time. No customer data was
used. No daily or annual volume was extrapolated.

## Illustrative break-even calculation

The supplied example prices developer time at $100/hour and avoidable
compute at $0.50/hour with 75% realization. It allows 24 hours of Rust
implementation, review and rollout plus one hour of upkeep per 30 days.
For JS it allows eight hours plus 0.25 hours of upkeep per 30 days. These
assumptions require replacement with actual project costs. Each standalone
decision pays for the full application qualification through rollback,
about 280 seconds for TypeDoc and 53.71 seconds for SQL Formatter.

| Repair scenario over 365 days | Cost difference | Conservative time saved per run | Break-even runs |
| --- | ---: | ---: | ---: |
| Optimized JS versus original | $1,104.21 | 1.46 s | 7,252,334 |
| Windowed Rust versus original | $3,616.71 | 1.58 s | 21,969,972 |
| Windowed Rust versus optimized JS | $2,512.50 | 0.097 s | 248,221,887 |

The model uses the smaller lower quartile of paired training and
validation savings. Counts use unrounded values. These are required
successful launches after the volume discount. The much smaller G6.15
setup-only payback excluded engineering and maintenance. Most of the
speedup here comes from the algorithm change available in JS. A team
considering this case should evaluate that option first.

## Missing production evidence

The local Apple M4 Pro is ineligible for controlled qualification. The
preflight recorded Darwin arm64, an unverified governor and unavailable
CPU thermal telemetry. It stopped before patching. The preflight shell
reported AC while the battery was discharging. Both exploratory application
processes reported battery power. These results do not change the original
SQLite benchmark protocol.

The next gate needs a dedicated Linux x86_64 host satisfying the
[control checks](migration-economics-v1.md), an approved workload mapping,
a complete 7–90 day opt-in window with sufficient successes, reviewed
output evidence and project-specific prices. No deployment or pilot was
enabled. The private package and evidence ZIP are local.

## Independent replay

Extract the evidence archive and run these commands from its root.
`ARCHIVES` must contain the two pinned upstream source archives
`typedoc.tgz` and `sql.tgz`. The portable archive uses aggregate capture
summaries and source inventories. Live database and original file checks
ran before packaging.

```sh
python3 check.py . ARCHIVES
python3 check-economics.py . costs.json
```
