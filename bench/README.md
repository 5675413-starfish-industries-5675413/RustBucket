# Preliminary benchmark tooling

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
the recorded version of an earlier run. This is not yet a final A/B campaign,
and none of these provisional rates is a capacity estimate or final SLO.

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
No controlled Linux campaign, capacity SLO result, or final charts exist yet.

Render a verified pilot pair (fresh output directory required):

```sh
.venv/bin/python -m pip install -r bench/report/requirements.txt
.venv/bin/python bench/report/plot_pair.py results/raw/unique-full-pilot-01-typescript results/raw/unique-full-pilot-01-rust --output results/raw/unique-pilot-figures
```

The PNG/SVG figures state n=1 and exploratory scope. Their directory includes
the verified pair data, input manifest hashes and generated-artifact hashes.
See docs/phase5-pilot-report.md for actual runs, including invalid high-load
calibration evidence that must not be used for a capacity ranking.
