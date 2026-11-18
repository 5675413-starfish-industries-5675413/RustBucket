# RustBucket

One API. Two implementations. Measurable tradeoffs.

A controlled TypeScript-to-Rust migration experiment for SQLite log ingestion.
Both services and database interoperability are implemented and locally tested;
final performance comparisons are pending. [Progress](docs/progress.md) records actual checks and gates. The
[master plan](docs/CODEX_MASTER_PLAN.md) controls the experiment; the
[contract](spec/behavior.md) defines exact behavior. No migration advantage is
claimed.

Prerequisites: Node **26.13.1**, npm **11.20.0**, Rust **1.100.0** with rustfmt/clippy,
k6 **2.4.0**, Python 3, SQLite CLI. Rust/k6 are needed for later gates, not running
the TypeScript API. Python inspectors currently use only the standard library.
macOS ARM64 is the development host; planned canonical comparison is Linux x86_64.
Run commands from the repository root with pinned executables on PATH.

```sh
make doctor
npm ci
make verify
DB_PATH=/absolute/path/to/logs.db PORT=3000 make run-ts
```

In another terminal:

```sh
curl -sS http://127.0.0.1:3000/health
curl -sS -H 'Content-Type: application/json' http://127.0.0.1:3000/v1/logs \
  --data '{"events":[{"id":"demo-001","timestamp":"2026-11-13T12:00:00Z","service":"checkout","level":"info","message":"Synthetic example"}]}'
curl -sS 'http://127.0.0.1:3000/v1/logs?service=checkout&limit=10'
```

POST returns 201 only after atomic commit; replaying that ID returns 409. Stop
with SIGTERM/Ctrl-C and relaunch with the same DB_PATH to retain data. The default
listener is loopback. No public deployment is provided. See
[architecture](docs/architecture.md) and [limitations](docs/limitations.md).

```sh
make build-ts       # production service and worker entrypoints
make test-ts        # unit/production-isolation + unchanged HTTP/fault suite
make test-contract  # unchanged external suite against both frozen implementations
make test-recovery  # deterministic barrier/kill/drain/overload tests on both
make test-harness   # subprocess mechanics only
make check-spec     # OpenAPI, contract hashes, independent SQLite checks
make verify         # both services, interop, schema/harness, lint/format/diff checks
```

To run the external suite against a supplied target:

```sh
RUSTBUCKET_TARGET=typescript \
RUSTBUCKET_BINARY=services/typescript/dist/main.js \
RUSTBUCKET_TEST_BINARY=dist/tests/service/test-main.js npm run test:contract
```

For Rust, use RUSTBUCKET_TARGET=rust and absolute executable
paths. Expected responses are never conditional on target. Missing binaries,
barriers, prerequisites or tests fail rather than skip. Test hooks are unavailable
from the production entrypoint. `make verify` now includes service acceptance;
it is not merely a harness self-check.

Use `python3 scripts/inspect-db.py /absolute/path/to/logs.db` after stopping the
service for independent row/schema/integrity inspection. It opens read-only and
never initializes a database. Local bulk artifacts live under ignored work/;
small reviewed evidence is under docs/evidence/. The real preliminary benchmark runner and reproduction commands are in
[bench/README.md](bench/README.md). Results remain preliminary until matched A/B
trials and all later gates pass.


Rust verification (from the repository root with the pinned Rust toolchain):

```sh
make build-rust
make test-rust
make test-interop
make verify-rust
DB_PATH=/absolute/path/to/logs.db PORT=3000 make run-rust
```

Stop the other service before reusing its database. Both obey the same contract;
see [migration status](docs/migration.md) for tested handoff and native SQLite
compile-option differences. The production Rust executable is
`target/release/rustbucket`; test-only fault binaries are built separately under
`target/test-hooks`. A passing contract suite is not a benchmark result.

The calibrated, replicated Mac campaign is prepared but has not run. Its reviewed
rates, SLO, remaining approval/power prerequisites and approximately four-hour
maximum schedule are in [the campaign review](docs/campaign-review.md).
`make bench-ab CAMPAIGN_ID=unique-campaign` enforces the committed configuration
and correctness preflight before measurement. No final migration verdict exists.
