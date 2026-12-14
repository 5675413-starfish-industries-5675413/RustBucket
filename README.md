# RustBucket

RustBucket helps developers verify a TypeScript component, migrate it to Rust
and switch back while retaining committed data.

**Try the independent migration.** With the [prerequisites](docs/migration-qualification-v1.md)
installed, run `make migration-qualification MIGRATION_PACKAGE=work/qualification-01`.
This packs the [local npm toolkit](distribution/README.md), installs it in a
fresh directory, then ports JSON Server's query matcher through a Neon addon.
It runs the original tests and checks live fallback and rollback. The application
continues to own its HTTP and storage layers. See the
[binding choices](docs/migration-binding-review.md).

**Migration tooling:** [command-level](docs/migration-toolkit-v1.md) and
[HTTP/state](docs/migration-http-v1.md) workflows record an original and check a
replacement against explicit expectations and independently observed state. Try
`make migration-example MIGRATION_RUN=work/my-first-migration` or
`make migration-http-example MIGRATION_HTTP_RUN=work/my-http-migration`. The
[assessment and agent handoff](docs/migration-assessment-v1.md) adds source/dependency
evidence, explicit boundary decisions, verified builds/tests and resumable tasks;
try `make migration-assessment-example MIGRATION_ASSESSMENT_RUN=work/my-assessment`.
Run `make migration-adoption-example` for a fresh assessment followed by a live
[HTTP switch and rollback](docs/migration-adoption-v1.md) on synthetic data.
Run these commands in the checkout or use `make -C /path/to/RustBucket` before
the target name. Each example needs fresh output directories.
The
[product plan](docs/MIGRATION_PRODUCT_PLAN.md) extends RustBucket beyond its original
service experiment; whole-app translation, automatic binding generation, production cutover and desktop
integration are not yet provided by these workflows.

**Current maintenance variant M2:** Rust `0.1.2` uses `time 0.3.55` and the fixed
`pin-project-lite 0.2.19`. It is separately verified and unbenchmarked. The
published comparisons below refer only to frozen A/B. The `bench-frozen-*`
commands reproduce those builds in a separate pinned checkout; current service
code is never labeled B. See [maintenance verification](docs/maintenance-m2.md).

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
| `make test-gates` | Confirm six deliberate service defects fail unchanged contract assertions |
| `make test-differential` | Seeded production A/M2 requests and independent persistence checks |
| `make audit-verification REPORT=.../report.json` | Recheck every saved differential observation |
| `make test-bench test-report` | Measurement validity and analysis/controller checks |

`make verify` includes the additional [gate self-tests, seeded sequences and
evidence checks](docs/verification.md). That guide covers exact replay and optional
three-way testing with frozen Rust B. These checks do not measure performance. [H1 lifecycle maintenance](docs/harness-maintenance-h1.md)
corrects the macOS zombie-process cleanup race while retaining the contract assertions.

For a small, non-publishable benchmark on the verified Mac build:

```sh
make bench-frozen-prepare    # isolated clone at the reviewed comparison commit
make bench-frozen-setup      # install that clone's locked dependencies
make bench-frozen-build      # require original tagged source/binary hashes
make bench-frozen-smoke VARIANT=typescript RUN_ID=unique-smoke-ts-001
make bench-frozen-smoke VARIANT=rust RUN_ID=unique-smoke-rust-001
make bench-frozen-plan CAMPAIGN_ID=unique-campaign
# Only on a qualified Mac host, on AC, with about four hours available:
make bench-frozen-ab CAMPAIGN_ID=unique-campaign
```

Results live under `work/frozen-comparison-v1/results/raw`, separate from current
service builds. Run the original reporting commands from that clone. Existing
`bench-ab`/runner commands still reject maintenance Rust as B; no guard was
relaxed. The wrapper refuses dirty source, moved tags or the wrong revision and
never resets user files. See [frozen reproduction](docs/frozen-benchmark.md).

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
