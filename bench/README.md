# Benchmark tooling and reproduction

Install the pinned runtime tools on PATH, then from the repository root:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r bench/requirements.txt
.venv/bin/python bench/runner/test_runner.py
.venv/bin/python bench/runner/run.py --smoke --run-id unique-smoke-001
.venv/bin/python bench/runner/run.py --profile write-small --run-id unique-pilot-001 --pair p0001
.venv/bin/python bench/runner/run.py --profile write-small --run-id unique-pilot-002 --pair p0001
.venv/bin/python bench/report/summarize.py results/raw/unique-pilot-001 results/raw/unique-pilot-002
```

Never reuse a run ID or delete failed-run evidence to hide failures. Smoke runs
are tooling checks only. Default preliminary runs include 30s warmup, 120s
measurement and 30s cooldown. Identical paired runs use fresh databases and the
same pair/fixture/profile. Other profiles: write-batched, read-filtered,
mixed-80w-20r, mixed-20w-80r, overload-step. Read/mixed profiles create 100k seed
rows. Overload uses ramping arrival rate; ordinary profiles use constant arrival
rate. The runner accepts `--variant typescript` (default) or `--variant rust`;
each must match its verified local baseline tag and recorded build hashes.

See docs/methodology.md for definitions, calibration gates and confounders.
Service and generator process sampling needs OS process-inspection and loopback
permissions. Missing tools, altered frozen source/build, dropped iterations,
ledger mismatch, persisted-data corruption or missing samples fail the run.
Failures retain an atomic invalid manifest and raw artifacts. No metrics are
invented when tools cannot run. Reports recompute from raw data and reject hash
mismatches. Bulk raw output stays ignored under results/raw/.

The service/contract is frozen. Benchmark tooling evolves separately and records
its file hashes alongside baseline SHA. A runner change cannot silently replace
the recorded version of an earlier run. Historical preliminary runs remain separate from the completed exploratory
campaign. See ../docs/phase5-results.md for the final evidence.

Run an exploratory A/B/B/A pilot with fresh databases and paired IDs:

```sh
make test-bench
make bench-pilot CAMPAIGN_ID=unique-mixed-pilot PROFILE=mixed-80w-20r
# Full-duration preliminary pair (not a final, calibrated campaign):
make bench-pilot CAMPAIGN_ID=unique-full-pilot TRIAL_PAIRS=1 PILOT_FLAGS=
.venv/bin/python bench/report/pair.py results/raw/unique-full-pilot-01-typescript results/raw/unique-full-pilot-01-rust
```

`bench-pilot` defaults to two smoke pairs. Omit the smoke flag only intentionally:
each full run takes approximately three minutes plus build/DB verification.
The orchestrator records order, commands and per-pair reports in its unique
campaign directory under results/raw. Failures stop the pilot and remain invalid.
The pair checker independently reopens the persisted databases, recomputes input
hashes and summaries, and rejects mismatched settings or concurrent runs.
It discloses native compile-option differences instead of treating them as equal.

Current Rust binary evidence is macOS ARM64 specific. Reproduction on another
host requires verified build provenance for that host, not bypassing hash checks.
No controlled Linux campaign exists. Mac capacity outcomes and final charts
are documented in ../docs/final-report.md.

Render a verified pilot pair (fresh output directory required):

```sh
.venv/bin/python -m pip install -r bench/report/requirements.txt
.venv/bin/python bench/report/plot_pair.py results/raw/unique-full-pilot-01-typescript results/raw/unique-full-pilot-01-rust --output results/raw/unique-pilot-figures
```

The PNG/SVG figures state n=1 and exploratory scope. Their directory includes
the verified pair data, input manifest hashes and generated-artifact hashes.
See docs/phase5-pilot-report.md for actual runs, including invalid high-load
calibration evidence that must not be used for a capacity ranking.

## Calibrated recorder and full reproduction

The current recorder stores actual request-body SHA-256 hashes. Python independently
reconstructs the deterministic payload, verifies its hash, derives UTF-8 byte
length, then checks every acknowledged event in SQLite. This removes an expensive
interpreted byte-count loop without weakening persistence checks. Old ledger
formats remain readable; failed old runs remain invalid. New samples include both
wall and monotonic clocks for aligned timelines, and clock discontinuities fail
the run. Post-load ledger verification is excluded from the measured phase.

```sh
.venv/bin/python bench/runner/calibrate.py --campaign-id unique-calibration
.venv/bin/python bench/report/recovery.py results/raw/RECOVERY_RUN
.venv/bin/python bench/runner/campaign.py --campaign-id unique-campaign --dry-run
# Only after reviewing/committing the configuration, on AC power:
make bench-ab CAMPAIGN_ID=unique-campaign
```

The historical exploratory campaign is complete; see ../docs/phase5-results.md.
Future `make bench-ab` defaults to bench/experiments/mac-exploratory-v2.json,
which retains E1/E2 and uses the verified guarded E3 profile. The original v1
plan stays available with `--plan bench/experiments/mac-exploratory-v1.json` for
historical inspection; its E3 scheduler boundary failure is documented, so use v2
for new collection. The new full v2 orchestration has not been measured end to end.
Its maximum is 76 trials, 14,070 scheduled seconds (~3h55m), plus tests, builds,
DB verification and reports. No automatic replacement of invalid trials occurs.
Invalid E1/E3 stops collection; valid capacity SLO failures are recorded outcomes.

The controller rejects uncommitted benchmark code/configuration, changed tags or
cross-trial environment/binary/SQLite settings, and non-AC power. It runs the full
correctness preflight first and holds a temporary idle-sleep assertion for its own
lifetime. No persistent power settings are changed. Actual thermal telemetry is
unavailable here, so even completed repetitions remain exploratory Mac evidence.

`run.py --capacity` records E2 outcomes without treating legitimate 429/timeouts
as E1 equality success; the separate fixed SLO evaluator decides whether a tested
rate passes. `--rate N` explicitly overrides a constant rate and is recorded in
the manifest; it cannot override a ramp. `--calibration` uses short windows that
are never accepted as full trials. Final rates and SLO must be committed before
the full campaign, never selected after seeing its results.

## Regenerate the completed campaign

Restore the three hash-verified raw archives listed in ../docs/reproduction.md
under results/raw, preserving every run/controller directory name. Then:

```sh
make report-campaign REPORT_DIR=work/completed-campaign-report-001
```

This reopens persisted databases, verifies raw artifacts, regenerates five E1
pair sets plus memory/latency overview, capacity and recovery plots, and compares
E1 numerical statistics to the reviewed evidence. Inputs remain immutable; output
must be a new directory outside raw evidence. It can take several minutes to
inspect millions of acknowledged events. `RAW_ROOT=/path/to/restored/raw` supports
archives outside the checkout. This is historical report reproduction, not a
new measurement campaign or a claim that arbitrary future run IDs fit that report.
