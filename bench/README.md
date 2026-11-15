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
rate. The runner presently accepts A only, not an unverified Rust executable.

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
