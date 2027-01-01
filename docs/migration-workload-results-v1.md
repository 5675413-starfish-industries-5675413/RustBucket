# G6.14 · Choosing a route before the application starts

**Keep TypeScript for five jobs. Consider a Rust pilot only for bulk
TypeDoc link repair.** The earlier fixed route was the fastest measured
option on that job. Use the new planner to skip unnecessary preloads
and test workload-specific routes. It does not establish a universal
speed advantage over fixed routing.

## Whole-application results

Each cell is the median elapsed time in milliseconds for 20 fresh CLI
processes. “Planned” uses the unmodified command on clean, single,
short and report. It uses recent-batch scoring on mixed and bulk. The
last column is the median of the 20 paired planned/original ratios.

| TypeDoc job | Original | One-row JS | Fixed auto | Per-batch adaptive | Planned | Ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All anchors valid | 392.51 | 400.06 | 405.69 | 408.03 | 394.44 | 0.992 |
| One missing | 434.45 | 413.57 | 412.36 | 420.55 | 432.81 | 0.997 |
| 16 missing, mixed lengths | 969.54 | 455.96 | 428.94 | 457.81 | 452.74 | 0.467 |
| 48 missing | 2,136.40 | 594.56 | 466.22 | 595.19 | 473.03 | 0.221 |

| SQL Formatter job | Original | Patched off | Forced Rust | Per-input adaptive | Planned | Ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Short query | 50.90 | 50.64 | 57.05 | 55.31 | 50.69 | 1.004 |
| 120 statements | 78.66 | 78.35 | 90.80 | 84.22 | 78.80 | 1.003 |

The planner avoided the RustBucket preload in 80 of the 120 timed planned
launches. These used the same original artifact and options as their
controls. Their small timing differences reflect run variability.
Compared with loading the prior adaptive path, the SQL launches were
8.5% and 7.2% faster by paired median. The single-link case illustrates
a tradeoff. The original path was 3.8% slower than the adaptive path,
which uses a more efficient JavaScript scorer even when Rust stays off.

**Bulk.** Planned scoring used 370 native calls for 22,693 names,
leaving 875 in JS. It won 20/20 paired runs against each of original
TypeScript, one-row JS and the prior adaptive path. Median paired
reductions were 77.9%, 20.1% and 20.0%. The fixed heuristic was
competitive and slightly faster. Planned/fixed was 1.018 with six wins
in 20 pairs. Keep fixed routing as a comparison for any pilot.

**Mixed.** Planned scoring used 44 native calls for 2,648 names and
left 5,208 in JS. It beat the original in 20/20 pairs but won only
12/20 against one-row JS with a ratio of 0.996. Fixed routing was fastest
but its median improvement over one-row JS was below the 10% gate.
Retain TypeScript and evaluate the simpler algorithm improvement separately.

## Design and verification

The [launch policy](migration-workload-v1.md) applied the measured
1,638,400-cell cold threshold to the last 32 sufficiently dense batches.
The G6.13 per-batch control never reached that size on these jobs.
SQL calibration again returned two null thresholds. The thresholds
came from new binaries, 216 paired calibration samples and separate
holdouts. A component result permits an application trial only.

The application gate required a planned median paired ratio at most
0.90, at least 17 wins out of 20 and a p95 ratio at most 1.05 against
original, optimized JS (patched off for SQL) and prior adaptive.
Fixed routing was a diagnostic comparison. The recorded recommendation
applies to the planned route. A trial plan is not adoption approval.
Discard a losing trial plan and keep the unmodified launch.

The TypeDoc documents each contain 490 generated headings plus the
document title, and 96 links. The observer ran once per class. Validation
changed the suffix of broken anchors and document content while keeping
the same sizes and order. These are closely related constructed workloads.
There is no fleet-wide workload sample. SQL used no observer because its
calibration rejected both functions.

Five arms occupied each order position four times per job. The final
comparison includes 30 warmups, 600 timed launches and six rollback
checks. Timers cover startup, child processes, optional preload and
traces, native activation, application processing and persisted writes.
Calibration, observation, offline planning and independent verification
are separate costs. The bulk observation alone took about 608 ms.
Plan reuse matters for short-lived jobs.

Python independently reconstructed the rolling and fixed routing counts
from link order, rebuilt ratios, win counts and tails, checked normalized
CLI output and read 6,148 persisted files. It validated sitemap times
against launch intervals before normalization. Source restoration matched
693 TypeDoc source files and all 219 SQL Formatter archive files. The
compiled utilities also matched. Tests passed before and after rollback
with identical names and statuses against the verified baselines.

| Application | Passed per stage | Upstream pending | Other checks |
| --- | ---: | ---: | --- |
| [TypeDoc 0.28.20](https://github.com/TypeStrong/typedoc/tree/6d8c856bbb46b089371952981f113c3e318818fd) | 1,059 | 4 | 48 test files |
| [SQL Formatter 15.10.1](https://github.com/sql-formatter-org/sql-formatter/tree/ccbe8345ce1316cf3fb03ae6c76e1a9bdbabddc9) | 5,922 | 1 | 63 snapshots |

The first SQL run triggered pnpm's upstream prepare script, which
reformatted the patch. Rollback refused the changed digest. Reapplying
the pinned formatter to the generated source reproduced the altered file
exactly. All other archive files matched. The original SQL evidence
remains in the archive under `study` and is excluded. We used a new
disposable copy, disabled implicit dependency installation on the
previously provisioned tree and checked source digests after build and
test. The entire SQL schedule ran again in `repeat-sql` with the same
inputs, controls, order, host and power class. No TypeDoc rows were
replaced. The later SQL rollback used the standard digest guard.

The Mac reported AC throughout measured checks while its charge declined.
These results are exploratory on Apple M4 Pro, Darwin 25.6.0 arm64,
Node 26.13.1 and Rust 1.100.0. Thermals and background load were
uncontrolled. The results do not establish a Linux, desktop or service
performance claim.

## Reproduction

Use the [gate record](evidence/migration-workload-v1-gate.json) for the
exact delta, command history, pins and exceptions. To replay the
portable evidence, verify the ZIP digest, extract it to a clean directory,
and supply the original archives as `typedoc.tgz` and `sql.tgz` in the
second directory.

```sh
python3 qualification/workload/check.py EXTRACTED ARCHIVE_DIRECTORY
```

For a new study, prepare clean disposable app copies with the pinned
G6.12 and G6.13 toolchains. Use a short temporary parent directory
outside the repository for TypeDoc projects. Its package discovery
changes the rendered pages if it finds an enclosing project. Save that
directory path in `ROOT/short`. Place the TypeDoc working and reference
copies under that parent as `app` and `base`. Use `ROOT/sqlapp` and
`ROOT/sqlbase` for SQL. Generate and calibrate fresh candidates with
the gate commands. Supply matching original Mocha and Jest baseline
receipts in `ROOT/baseline.json` and `ROOT/sqlbase.json`. Set
`DOC_BIN` and `SQL_BIN` to the directories containing pnpm 10.28.0
and 11.9.0 respectively.

```sh
node qualification/workload/setup.mjs "$ROOT" apply
node qualification/workload/study.mjs "$ROOT" train
node qualification/workload/study.mjs "$ROOT" run
node qualification/workload/guards.mjs "$ROOT"
node qualification/workload/setup.mjs "$ROOT" rollback
node qualification/workload/study.mjs "$ROOT" rollback
python3 qualification/workload/check.py "$ROOT" ARCHIVE_DIRECTORY
```

The checker is specific to the observed campaign, including its
thresholds. New environments can produce different thresholds and
should receive their own qualification. Preserve unexpected results.
