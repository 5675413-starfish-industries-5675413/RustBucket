# RustBucket

One API. Two implementations. Measurable tradeoffs.

**Maintenance branch M1:** this checkout builds Rust `0.1.1` with `time 0.3.55`
in place of unmaintained `chrono`. It is a separately verified, unbenchmarked
variant. The published comparisons below refer only to frozen A/B. Use the
comparison checkout at `a9fe4b0` (with both baseline tags) for the frozen benchmark
commands; this branch intentionally fails the B source guard. See
[M1 maintenance and verification](docs/maintenance-m1.md).

RustBucket is a SQLite log-ingestion service implemented in TypeScript and Rust,
with a frozen HTTP contract, shared external tests and a measured migration
experiment. Both backends implement atomic batches, bounded admission and
sequential database handoff.

The completed **exploratory Mac** campaign found 85.87–91.60% lower median steady
process RSS for Rust across five equal-load profiles. Successful p95 latency
mostly matched. Capacity ranking is inconclusive; Rust had higher median
rejections in the overload experiment. These are whole-stack observations on one
host, not general language rankings. See the [final report](docs/final-report.md),
[results and figures](docs/phase5-results.md), [limitations](docs/limitations.md)
and [claims audit](docs/claims-to-evidence.md).

```mermaid
flowchart LR
    HTTP[Loopback HTTP] --> Guard[Global admission and strict validation]
    Guard --> Writes[Write count and byte budget]
    Guard --> Reads[Read count budget]
    Writes --> Writer[Dedicated writer: one transaction per POST]
    Reads --> Reader[Dedicated reader]
    Writer --> DB[(SQLite WAL / FULL)]
    DB --> Reader
```

Run commands from the repository root. Service/tests require Node **26.13.1**,
npm **11.20.0**, Rust **1.100.0** with rustfmt/clippy, Python 3 and a native C/C++
build toolchain for SQLite. Measurement additionally requires k6 **2.4.0**,
SQLite CLI and the pinned Python dependencies below. The measured environment
used Python **3.15.2**, macOS **26.6.2 ARM64**. Linux CI is correctness-only; [GitHub delivery](docs/github-delivery.md) records
the published run and results. No Windows verification is claimed.

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r bench/report/requirements.txt
make doctor                 # requires all measurement tools, including k6
make verify test-bench test-report
make demo                   # real API calls, TS -> Rust -> TS, independent DB checks
```

On a Mac that may sleep, run verification with `caffeinate -i make verify
test-bench test-report demo`. This is a temporary assertion, not a power-setting
change. The full measured campaign separately requires AC power.

Start TypeScript with a writable, persistent path; the parent directory must exist:

```sh
mkdir -p work/demo
DB_PATH="$PWD/work/demo/logs.db" PORT=3000 make run-ts
```

In another terminal:

```sh
curl --fail-with-body -sS http://127.0.0.1:3000/health
curl --fail-with-body -sS -H 'Content-Type: application/json' http://127.0.0.1:3000/v1/logs \
  --data '{"events":[{"id":"demo-001","timestamp":"2026-11-13T12:00:00Z","service":"checkout","level":"info","message":"Synthetic example"}]}'
curl --fail-with-body -sS 'http://127.0.0.1:3000/v1/logs?service=checkout&limit=10'
```

POST returns 201 with `{"accepted":1}` after commit. Replaying that ID returns
409. Stop with Ctrl-C, then run Rust on the same path:

```sh
DB_PATH="$PWD/work/demo/logs.db" PORT=3000 make run-rust
```

GET returns the same event. Stop before inspecting or handing the DB back to
TypeScript. `python3 scripts/inspect-db.py "$PWD/work/demo/logs.db"` independently
checks rows, schema and integrity. `make demo` automates these semantics with a
fresh temporary database and random local ports. A disconnect after admission
can have an ambiguous commit outcome; there is no exactly-once delivery promise.

| Command | Purpose |
|---|---|
| `make build-ts build-rust` | Production TypeScript and release Rust |
| `make test-ts` / `make test-rust` | Native tests plus identical external contract tests |
| `make test-contract` | Both targets, unchanged expected responses |
| `make test-recovery` | Handshaked kill, shutdown, worker death and admission tests |
| `make test-interop` | TS → Rust → TS persistence and production isolation |
| `make verify` | Builds, tests, OpenAPI/schema, format/lint/Clippy |
| `make test-bench test-report` | Measurement validity and analysis/controller checks |

For a small, non-publishable benchmark on the verified Mac build:

```sh
make bench-smoke RUN_ID=unique-smoke-001 PROFILE=write-small
make report RUNS=results/raw/unique-smoke-001
.venv/bin/python bench/runner/campaign.py --campaign-id unique-campaign --dry-run
# After committing the reviewed settings, on AC, with about four hours available:
make bench-ab CAMPAIGN_ID=unique-campaign
```

Run IDs must be unique. The guarded v2 full plan keeps the original E1/E2 settings
and uses the verified recovery schedule. It has not itself been run end to end;
the completed campaign used the separately documented historical continuation.
Binary provenance is deliberately host-specific: other hosts must establish
reviewed build evidence before measurement, not bypass checks. See
[reproduction](docs/reproduction.md) for raw archives, figures, exact scope and
[benchmark commands](bench/README.md). Smoke results are never performance claims.

[Architecture](docs/architecture.md), [migration](docs/migration.md),
[methodology](docs/methodology.md), [AI workflow](docs/ai-workflow.md) and
[progress](docs/progress.md) record the implementation and evidence. The
[master plan](docs/CODEX_MASTER_PLAN.md) and [contract](spec/behavior.md) remain
authoritative. The repository is published on GitHub; no service deployment has
been performed. Licensed under [Apache-2.0](LICENSE), as selected by the repository owner.
