# G6.13 · SQL Formatter and measured activation

**Keep SQL Formatter on its original TypeScript path.** Both migrated
functions were correct. Neither justified loading an addon. Even when
the adaptive profile avoided both loads, the patch, preload and tracing
still cost time. With both thresholds null, leave the patch unapplied.

## Application evidence

The independent application was [SQL Formatter 15.10.1](https://github.com/sql-formatter-org/sql-formatter/tree/ccbe8345ce1316cf3fb03ae6c76e1a9bdbabddc9),
an MIT-licensed TypeScript CLI. Its tokenizer canonicalizes reserved words
and its formatter handles multiline text. RustBucket recognized exactly
two of six exported arrows in `src/utils.ts`. It generated separate Rust
implementations, typed Neon bindings, tests and reversible edits for
`equalizeWhitespace` and `isMultiline`. The other four helpers stayed
unchanged. Each addon passed 134 differential cases, including a sweep
of the non-surrogate BMP, and two negative controls. Runtime probes
checked malformed UTF-16, UTF-8 overflow and three incorrect pins.

The original build, forced Rust, adaptive and restored stages each
passed the same 5,922 Jest tests in 27 suites with one upstream skip,
63 matched snapshots and identical test names and statuses. The forced
run recorded 38,980 normalization calls and 2,373 line checks in Rust.
The adaptive run kept all 41,353 in TypeScript. A Jest setup file shared
the host hooks with each test context. No upstream tests were edited.
After rebuilding, all 219 original archive files matched, including both
source and test files. The compiled utility matched its original digest.
Webpack emitted upstream bundle-size warnings and ts-jest reported a
hybrid module warning.

## Complete CLI measurements

Medians in milliseconds per fresh process include Node startup, the CLI,
file reads, formatting, writing the output file, and preload and tracing
when selected. Each cell has 20 timed launches. The last two columns
are medians of paired ratios against the original. Lower is better.

| Job | Original | Patched, off | Forced Rust | Adaptive | Forced / original | Adaptive / original |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Short query | 51.55 | 52.27 | 57.81 | 55.33 | 1.127 | 1.077 |
| 120 statements | 87.30 | 85.86 | 98.68 | 91.26 | 1.142 | 1.056 |
| Unicode and comments | 55.11 | 56.28 | 65.01 | 61.42 | 1.179 | 1.104 |
| 600,000-space keyword gap | 51.59 | 51.72 | 59.99 | 56.05 | 1.157 | 1.090 |

The gate required a median paired ratio at most 0.90 and 16/20 wins
against both the original and patched-off controls. The balanced study
used 16 warmups and 320 timed runs. Every mode occupied each position
five times per job. Four post-rollback launches also matched. Python
read and hashed all 340 persisted outputs, checked route traces and
recomputed decisions. The first 336-launch run had fixed order within
each job because two rotations canceled out. It is preserved under
`pilot/unbalanced` and excluded from these results.

## What changed after calibration

The [calibration procedure](migration-adaptive-v1.md) measures one cold
operation independently of CLI startup. The initial text pilot used
repeated words. A 524,288-unit threshold passed that narrow experiment.
A SQL keyword can contain a single long gap, so we added two such
holdouts per size, kept the original criteria and recalibrated both text
models. Training again proposed 524,288. Only four of six held-out pairs
won at each of the two largest sizes. That vetoed activation even with
a favorable median. Line detection never qualified. This is exploratory
workload development. The holdout does not represent production traffic.

The existing TypeDoc 0.28.20 distance component qualified at **1,638,400
cells per batch** on this host. The three largest held-out sizes each
won six of six pairs against the one-row JS scorer, with median ratios
of 0.826, 0.635 and 0.604. A mixed sequence verified 192 native scores
and 192 JS scores against the original, one load, small-batch bypass
after activation and explicit disable. This component experiment
does not establish a new TypeDoc application speedup. The
[G6.12 study](migration-batch-results-v1.md) measured a different policy.

All final calibration profiles comprise 216 pairs in 432 child processes.
Python independently regenerated the fixtures and expected answers.
Results apply to a single Apple M4 Pro, macOS arm64, Darwin 25.6.0,
Node 26.13.1, Rust 1.100.0 and pnpm 11.9.0 for SQL Formatter. The power
source reported AC at the checks while charge declined. Thermals and
background activity were uncontrolled. The SQL workloads are constructed.
No Linux, Electron or production performance claim follows.

## Reproduce and audit

Use the [gate manifest](evidence/migration-adaptive-v1-gate.json) for
the full command and file record. Use a clean, disposable workspace
and verify the archive SHA-256 before extraction. The application
scripts assume the paths below, the project’s pinned Node and Rust
toolchains and the specified pnpm on PATH.

```sh
d=work/g613
mkdir -p "$d/app"
curl -fL https://codeload.github.com/sql-formatter-org/sql-formatter/tar.gz/ccbe8345ce1316cf3fb03ae6c76e1a9bdbabddc9 -o "$d/sql.tgz"
echo "3c381d4bc6fb2b48e224112dd2d5703596e89107abe2ecb257732424f34b8877  $d/sql.tgz" | shasum -a 256 -c -
tar -xzf "$d/sql.tgz" --strip-components 1 -C "$d/app"
npm run build
(cd "$d/app" && pnpm install --frozen-lockfile --ignore-scripts && pnpm run build && pnpm run test --runInBand --json --outputFile=../base.json)
cp -R "$d/app" "$d/original"
tool=distribution/implement/cli.mjs
node "$tool" batch "$d/app" src/utils.ts "$d/sql" equalizeWhitespace isMultiline >"$d/sql.json"
pin=$(node -p "require('./$d/sql.json').candidate")
node "$tool" build "$d/app" "$d/sql" "$pin" dist/cjs/utils.js >"$d/sqlcheck.json"
verified=$(node -p "require('./$d/sqlcheck.json').verified")
node "$tool" calibrate "$d/app" "$d/sql" "$pin" "$verified" "$d/sql-profile.json" >"$d/sql-pin.json"
node qualification/adaptive/prepare.mjs "$d"
node qualification/adaptive/study.mjs "$d"
node qualification/adaptive/restore.mjs "$d"
node qualification/adaptive/study.mjs "$d" restored
```

For offline replay, extract the G6.13 evidence ZIP, verify its digest
against the gate and run `python3 qualification/adaptive/check.py EXTRACTED SQL_TGZ`.
The combined checker expects both profiles and tests the decisions of
this particular qualification. The portable archive contains a digest
inventory for the restored files. Live verification read the files
directly. Use `rustbucket-implement audit-profile FILE PIN` for either
individual profile. Rebuild and recalibrate on a new machine.
