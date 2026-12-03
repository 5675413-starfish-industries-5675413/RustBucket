# Reproduction

There are three distinct paths: build/test the services; collect new measurements;
or regenerate the historical report. Do not combine old and new runs merely
because their workload names match. Start with the root README's pinned tools.

## Build, API and restart

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r bench/report/requirements.txt
make doctor
make verify test-bench test-report
make demo
```

On Mac, use `caffeinate -i make verify test-bench test-report demo` to prevent
idle sleep during finite test deadlines. The demo launches production TS, Rust,
then TS on one fresh temporary DB, checks health/commit/duplicate/read semantics,
stops each process and inspects SQLite independently after each stop. It is not
a substitute for the full contract/fault suite. README curl commands provide the
manual equivalent using a persistent user-selected DB.

The Phase 7 reproduction used an isolated local clone plus the reviewed
uncommitted candidate files, **not a newly committed release checkout**. No
node_modules, dist, target or virtual environment was copied. `npm ci --offline`
used an existing package cache; Python dependencies installed into a new venv;
Rust used the locked local crate cache and fresh build outputs. Toolchains and
host remained the same. This validates clean-source installation/building on
that Mac, not an empty-machine network install or remote Linux execution.

## Frozen builds from a maintenance checkout

Current Rust is a separately versioned maintenance implementation. Use the
[isolated frozen entrypoint](frozen-benchmark.md) to reproduce the measured A/B
sources and hashes. The commands below are the original comparison commands;
run them inside the verified comparison clone, not against maintenance Rust.

## Small non-publishable measurement

```sh
make bench-smoke RUN_ID=unique-smoke-001 PROFILE=write-small
make report RUNS=results/raw/unique-smoke-001
.venv/bin/python bench/runner/run.py --smoke --variant rust --profile write-small \
  --run-id unique-smoke-rust-001 --pair p0001
```

Use a new identifier each time. Smoke uses 1 s idle, 2 s warmup, 10 s measurement,
2 s cooldown. It checks generator fidelity, sampling, hashes and persisted rows.
It is never an E1/E2/E3 result. Process inspection and loopback access are needed.
The runner compares source/build to the baseline tags; a clone without those
tags is insufficient. The Rust binary hash is host/build-specific. A different
host needs reviewed build provenance and calibration before a valid campaign;
there is no documented bypass that silently blesses an arbitrary binary.

## New exploratory Mac campaign

```sh
.venv/bin/python bench/runner/campaign.py --campaign-id unique-campaign --dry-run
make bench-ab CAMPAIGN_ID=unique-campaign
```

The second command requires all benchmark code/settings committed beforehand,
unchanged baseline tags/sources, macOS ARM64 and AC recognized by the actual host.
It runs correctness preflight and rejects cross-trial environment/input/native
build changes. The full v2 plan uses the original E1/E2 rates/SLO and the guarded
E3 schedule. Maximum 76 trials/14,070 scheduled seconds plus verification. The
controller retains invalid runs and stops; no hidden retries or deletion. A new
campaign is not authorized merely by reading these instructions; follow the
repository's Git and execution authorization rules.

The historical E3-only controller references historical continuation hashes;
it is not the entrypoint for an unrelated new campaign. The full v2 controller
is the future reproduction entrypoint and is tested offline, not claimed to have
run another 76-trial campaign. Controlled Linux measurement remains future work.

## Restore raw evidence and regenerate figures

Raw data is intentionally outside Git. The local delivery includes these ZIPs
and entry inventories with SHA-256 checks:

| Archive | SHA-256 | Contents |
|---|---|---|
| RustBucket-campaign-001-raw-evidence.zip | ffa119242305b5d59a8a7f20c89dbab4d5ad7fe37814533be63e29452b7d3b93 | Original controller and 36 valid E1 runs |
| RustBucket-continuation-001-raw-evidence.zip | 776c44e855696ae80bdc17a728a1388b925b2ae665ad02b102e3b2921bcd8fca | Remaining E1, E2, invalid original E3 |
| RustBucket-recovery-v2-raw-evidence.zip | c22909e3871ea6671110c821e70920e1ac6421030b8ae5e7545b44ed6a58cd04 | Ten guarded E3 runs, launch failure, AC stop and continuation |

Verify each archive digest with `shasum -a 256 ARCHIVE.zip` before extraction.
Inspect archive members and restore the enclosed controller/run directories under
`results/raw/` without changing their names or files. Preserve archived manifests,
including invalid/launch-failed attempts. Archive metadata under docs/evidence
records individual entries. Older calibration/pilot archives are separate and
are not pooled with these final results.

The original archive has a `RustBucket/results/raw/` prefix; the other two start
at run/controller names. In a fresh extraction directory, restore them together:

```sh
ARCHIVES=/absolute/path/to/delivery
mkdir -p work/restored-campaign-001
unzip "$ARCHIVES/RustBucket-campaign-001-raw-evidence.zip" -d work/restored-campaign-001
unzip "$ARCHIVES/RustBucket-continuation-001-raw-evidence.zip" -d work/restored-campaign-001/RustBucket/results/raw
unzip "$ARCHIVES/RustBucket-recovery-v2-raw-evidence.zip" -d work/restored-campaign-001/RustBucket/results/raw
make report-campaign RAW_ROOT="$PWD/work/restored-campaign-001/RustBucket/results/raw" REPORT_DIR=work/regenerated-report-001
```

If the runs are already under the checkout's `results/raw`, use:

```sh
make report-campaign REPORT_DIR=work/regenerated-report-001
# Or use restored evidence elsewhere:
make report-campaign RAW_ROOT=/absolute/path/to/raw REPORT_DIR=work/regenerated-report-002
```

The command performs eight analysis steps: five independently checked E1 pair
sets, equal-load overview, capacity, and recovery. Every report preserves input
hashes and generated-artifact hashes. The E1 overview must numerically equal the
reviewed evidence. Capacity/recovery recompute outcomes from raw ledgers and
stopped databases. Output must be new and outside raw evidence. PNG/SVG metadata
may vary with rendering environment; compare numerical tables and provenance,
not an unsupported promise of cross-platform byte-identical image files.

CI uses Ubuntu 24.04/Python 3.13.2 with the pinned Node/Rust versions and runs
correctness plus the API demo. It does not run k6 or make performance claims.
The local verification record excludes remote execution. The subsequent
authorized publication and remote CI result are recorded in github-delivery.md;
no service deployment was performed.
