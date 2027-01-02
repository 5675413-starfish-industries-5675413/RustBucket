# RustBucket

RustBucket helps developers verify a TypeScript component, migrate it to Rust
and switch back while retaining committed data.

## Assess a large project

With the installed 0.16.0 CLI, run the following outside your project.

```sh
rustbucket scope /absolute/path/to/project scopes > scope-result.json
rustbucket scope audit scopes "$(node -p 'require("./scope-result.json").pin')"
```

Open `scopes/review.md` to see dependencies, test paths and which components
need explicit checks. The [large-project guide](docs/migration-repository-v1.md) explains
coverage, limits and review steps. No project scripts run during assessment.

## Plan migration waves

Use the reviewed scope pin to generate dependency order, candidate priorities,
affected checks and reverse rollback steps. These commands run no project code.

```sh
rustbucket sequence scopes "$(node -p 'require("./scope-result.json").pin')" plan > sequence-result.json
rustbucket sequence audit plan "$(node -p 'require("./sequence-result.json").pin')"
```

Read `plan/review.md` and follow the [sequence guide](docs/migration-sequence-v1.md)
for an opt-in rehearsal with verified Rust bindings in a disposable copy.

## Start with your project

Use Node 26.13.1 and npm 11.20.0 in a new directory outside your app.
Check the [CLI guide](docs/migration-cli-v1.md) for prerequisites and the
[assessment guide](docs/migration-assessment-v1.md) for handoff steps.

```sh
npm install --prefix ./tools --offline --ignore-scripts --no-audit --no-fund ./rustbucket-migration-0.16.0-offline.tgz
export PATH="$PWD/tools/node_modules/.bin:$PATH"
rustbucket doctor
rustbucket init /absolute/path/to/project onboarding > init.json
```

Open `onboarding/README.md` and review the proposed checks in
`onboarding/assessment.json`. No project scripts have run. Then generate
an assessment and review the findings in `assessment/review.md`.

```sh
rustbucket plan onboarding "$(node -p 'require("./init.json").pin')" assessment
rustbucket assess audit assessment
```

To build and verify both packages from this checkout, run
`make migration-release MIGRATION_PACKAGE=work/release-01` with pinned
tools and dependencies. This includes the networked third-party qualification.
The packages stay local. Use a fresh output directory each time.

### Run a private offline pilot

To try a native migration without a populated Cargo cache, use the
[offline pilot kit](qualification/pilot/README.md). It builds a real addon
for a small TypeScript function in a disposable project, compares results
and restores the source. The trial needs the pinned compilers and linker.
For static discovery on your own project, use the kit's install command.

After the release check above, assemble and test the kit from the same
checkout with Python 3.11 or later. Assembly can fetch missing locked crates.

```sh
make migration-pilot MIGRATION_PACKAGE=work/release-01 MIGRATION_PILOT=work/pilot-01
```

The new directory contains `rustbucket-pilot-v1.zip`, `receipt.json` and
`check.json`. Keep the receipt separately for verification. The bundle is
private and contains source for one locked binding template. The trial
cannot establish a production performance advantage.

## Migration workflows

**Try the independent migration.** With the [prerequisites](docs/migration-qualification-v1.md)
installed, run `make migration-qualification MIGRATION_PACKAGE=work/qualification-01`.
This packs the [local npm toolkit](distribution/README.md), installs it in a
fresh directory, then ports JSON Server's query matcher through a Neon addon.
It runs the original tests and checks live fallback and rollback. The application
continues to own its HTTP and storage layers. See the
[binding choices](docs/migration-binding-review.md).

**Estimate migration costs.** [Opt-in workload capture](docs/migration-economics-v1.md)
uses local aggregate counts, controlled qualification and project costs to
check whether a faster strategy would recover its costs. See the
[rehearsal results](docs/migration-economics-results-v1.md).
For controlled application studies, start with `make migration-production-preflight`
and the [host, workload and pricing guide](docs/migration-production-v1.md).

**Compare migration strategies.** The [qualification command](docs/migration-strategy-v1.md)
builds and tests candidates, selects a strategy on training runs and verifies it
on separate inputs before rolling back. See the [application results](docs/migration-strategy-results-v1.md).

**Choose a launch plan.** [Workload-aware routing](docs/migration-workload-v1.md)
skips the preload for rejected candidates and checks repeated scoring work
across batches. See the [TypeDoc and SQL Formatter comparison](docs/migration-workload-results-v1.md).

**Measure when to load Rust.** [Calibrate a generated route](docs/migration-adaptive-v1.md)
against its JavaScript control. The [SQL Formatter study](docs/migration-adaptive-results-v1.md)
shows why even a correct migration can be worth leaving disabled.

**Generate a binding for your own function.** Supply a TypeScript declaration
and a Rust implementation. The [typed binding guide](docs/migration-binding-v1.md)
shows how to preview the types, build the addon, verify examples against both
implementations and restore TypeScript. Run
`make migration-binding-example MIGRATION_BINDING=work/binding-01` to try it.

**Install without a Rust toolchain.** Build the [native package pair](docs/migration-native-v1.md)
on a trusted matching host. The example above tests an offline npm installation,
an incompatible CPU, missing and mismatched addons, and rollback. The original
TypeScript implementation remains the default.

**Try the [Electron migration](docs/migration-electron-v1.md).** On macOS arm64,
`make migration-electron MIGRATION_ELECTRON=work/desktop-01` builds a pinned
LosslessCut copy, migrates black-frame and silence interval handling to Rust,
and tests the packaged application and rollback against synthetic media.
The [paired desktop benchmark](docs/migration-electron-performance-v1.md)
supports keeping TypeScript for these scans. Rust won five of twelve pairs
on each recorded workload.

**Inspect a collection boundary.** Use `rustbucket-implement inspect APP FILE`
to find supported map and sum pipelines or a weighted edit-distance loop.
The [batch guide](docs/migration-batch-v1.md) explains generation and
deferred addon loading. See [measured CLI results](docs/migration-batch-results-v1.md).

**Generate a Rust candidate.** The [implementation guide](docs/migration-implementation-v1.md)
covers supported string transformations, generated differential tests and
reversible source patches. In the [TypeDoc study](docs/migration-implementation-results-v1.md),
the Rust versions passed correctness checks but took longer on full CLI jobs.
The recommendation was to keep TypeScript.

**Run the whole workflow.** The [TypeDoc qualification](docs/migration-orchestration-v1.md)
uses `rustbucket-migrate` to link discovery, a reviewed Rust port, matched
benchmarks, opt-in adoption and rollback in a disposable application.
Use the same command with your own reviewed recipe and upstream tests.

**Find a component worth measuring.** Use the [opportunity CLI](docs/migration-opportunity-v1.md)
to scan without executing application code. A separate trusted workload
profiles CPU usage and call counts, ranks candidates and generates
benchmark plans. See [the two measured examples](docs/migration-opportunity-results-v1.md).

**Decide whether to port a component.** The [decision CLI](docs/migration-decision-v1.md)
compares direct TypeScript, optimized TypeScript and verified native calls with
matched chunking controls. Start with TypeScript alone or run
`make migration-decision-example MIGRATION_BINDING=work/readings-01 MIGRATION_DECISION=work/decision-01`
from the checkout. Read `work/decision-01/decision.md` and retain the printed hash.
The [two worked examples](docs/migration-decision-results-v1.md) show how to
interpret different bottlenecks and failed criteria.

**Check the performance tradeoff.** Keep the printed fresh installation path.
The [filter comparison](docs/migration-performance-v1.md) checks two additional
implementations, then measures all four in the same application. The default
remains TypeScript. These commands run from the checkout.

**Inventory only.** Run
`make migration-discover MIGRATION_PROJECT=/absolute/project MIGRATION_DISCOVERY=work/inventory-01`
from this checkout or use `rustbucket-assess discover PROJECT NEW_DIR` in
the local toolkit 0.16.0. Review the proposed inventory and package entry
points before [assessment](docs/migration-assessment-v1.md). No project scripts
run during discovery. See the [scope comparison](docs/migration-scope.md).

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
service experiment. Whole-app translation, production cutover and general desktop
conversion remain outside these workflows.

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
make test-migration-scope    # independent Oxc check for JS/TS scopes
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
