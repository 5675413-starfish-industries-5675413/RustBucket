# G6.18 controlled application qualification

The question is whether moving a specific CLI workload to Rust saves enough
avoidable cost to justify a pilot. The original ingestion-service A/B study
has a [separate protocol](linux-host-preparation.md). This workflow has no
deployment step. See [verified progress](progress.md) for actual executions.

## Dedicated host

Use a fresh RustBucket checkout and an unprivileged account on a reserved
Linux x86_64 machine. Review physical isolation, competing activity, cooling,
storage, CPU topology and power telemetry with its operator. Keep evidence on
persistent private local storage. Never store a multi-day window in temporary
storage. Record the host inventory and study digest separately. The fingerprint
describes a configuration and can be shared by different machines.

Install the repository's Node 26.13.1, npm 11.20.0, rustup toolchain 1.100.0
with rustfmt and Clippy, Python 3.13.2 with venv, Git, C/C++ compiler, GNU
Make and tar. Use the version pins in the checkout. Run from the repository
root. The host kit includes the two upstream archives. Alternatively download
the revisions in [workloads.json](../qualification/production/workloads.json)
from TypeStrong/typedoc and sql-formatter-org/sql-formatter via GitHub codeload
as `typedoc.tgz` and `sql.tgz`. Preparation checks both hashes before extraction.

```sh
set -eu
umask 077
q=qualification/production
make migration-production-preflight
df -h .
lscpu
findmnt -T .
bash "$q/linux-setup.sh" "$ROOT" "$ARCHIVES"
```

Set `ROOT` to an unused absolute path of at most 48 characters with an
existing private parent, for example `/data/rb/study01`. Set `ARCHIVES`
to the absolute directory holding both archives. The setup requires a
clean installation and network access to registries. It runs locked installs,
the RustBucket correctness suite, independent upstream builds, original tests
and a fixture preview. It executes third-party code. Review that code first.
No privileged settings are changed. Use a new directory after any failure.

[Host checks](../qualification/production/host.mjs) add tool versions,
common container markers, CPU quota checks on the visible cgroup v2 hierarchy,
an unprivileged account and clean build settings to the
[existing controls](migration-economics-v1.md). Missing AC, governor, CPU
temperature or quota telemetry blocks collection. Operator review remains
necessary for virtualization and hidden host limits. After setup, let load
settle and run the preflight again. Record the reviewed `reading.target`
independently as `TARGET`. Freeze the reviewed code, inputs and settings
before collecting evidence. Do not automatically approve a new fingerprint.

```sh
node "$q/host.mjs"
node "$q/study.mjs" controlled "$ROOT" "$ARCHIVES" "$TARGET" --dedicated
```

Retain the returned study pin as `STUDY`. Failure leaves intermediate evidence
and no successful study receipt. The original and patched applications run
sequentially. The runner checks the machine around each study. The existing
controller samples around each application launch and during calibration.
Sampling can miss transients. Avoid concurrent tasks and review logs.

## What these workloads cover

| Class | Training and held-out input | Applicability limit |
|---|---|---|
| SQL Formatter `mysql` | Upstream table definitions and a separate long performance query | MySQL CLI formatting only |
| TypeDoc `includes` | Two upstream examples of including code regions | Small documentation builds |
| TypeDoc `repair` | Two disjoint 300-heading corpora with 40 broken links each | Constructed high-cost case |

Each job uses 10 training blocks and 20 validation blocks, separate warmups,
an original control and a JS or disabled control. The locked choice must pass
validation and rollback. Python checks source files, test identities, launch
order, dispatch, stored outputs and selection independently. The existing
strategy audit requires the workload route for repair. If calibration omits
it, stop and review the protocol. Do not force a route or promote a runner-up.
The fixed 1,000-launch horizon is a screening assumption. A real owner must
accept it and the workload match. If the real jobs differ materially, prepare
a new reviewed adapter and qualification before considering adoption.

## Local rehearsal

Use a fresh root, the pinned tools and a built checkout (`npm ci`, then
`make build-harness`). The following commands exercise the real applications
and six original CLI jobs with illustrative costs. Run the last commands
after setting `STUDY` to the pin from the rehearsal.

```sh
node "$q/prepare.mjs" "$ROOT" "$ARCHIVES"
node "$q/study.mjs" rehearse "$ROOT" "$ARCHIVES"
node qualification/economics/rehearse.mjs "$ROOT"
bash "$q/replay.sh" "$ROOT" "$STUDY"
```

No production volume or net benefit is projected. Rehearsal evidence cannot
authorize observation. Run `make test-migration-production` for gate tests.

## Approved production window

Do this separately for each project, only after a controlled study. Use the
same approved host for its normal work after the isolated benchmark. Do not
transfer frequency from another host. If the host does not run representative
jobs, stop. Set `KEY` to `sql` or `typedoc`. Set `PLAN`, `COSTS` and `WINDOW`
to new private paths outside Git.

```sh
node "$q/gate.mjs" template "$ROOT" "$STUDY" "$KEY" > "$PLAN"
cp examples/migration/economics/costs.json "$COSTS"
```

Replace sample prices with project estimates. Record evidence for loaded
labor, avoidable compute, realized savings fraction, volume discount, setup,
review, rollout, ownership and recurring charges. Leave both review flags
false until the final command. The double-labor stress case requires a base
hourly rate at or below 5,000 USD. Replace each null approval field with
the SHA-256 of the corresponding private record, except `earliestMs` and
`latestMs`, which are UTC epoch milliseconds. Use distinct signed-off records
for consent and each job mapping, and the digest of the exact costs file for
`pricing`. Keep records private. A digest cannot authenticate consent or
job semantics. Have the operator verify the plan and separately record its
SHA-256 as `PLAN_PIN` and the costs digest as `COST_PIN`. Allow at least seven
days after opening, including time to close, and at most 90 days in total.

```sh
node "$q/gate.mjs" open "$ROOT" "$STUDY" "$KEY" "$WINDOW" "$PLAN" "$PLAN_PIN" "$COSTS" --opt-in-production
```

Keep the returned pin as `SESSION`. Use the following wrapper once per
approved original job in its normal working directory. Use an absolute
path for `q` there. Pass the actual executable and arguments as the shell's
positional parameters. Never replay a job to repair a count. The wrapper
checks the approved mapping and expiry at launch. Stop admitting jobs early
enough to drain. It does not interrupt in-flight work at expiry.

```sh
node "$q/gate.mjs" run "$WINDOW" "$SESSION" "$PLAN" "$PLAN_PIN" "$JOB" -- "$@"
```

Return to the repository, drain every job and close once. Record the returned
pin as `CAPTURE`. The lower-level G6.16 CLI remains available. Using it
directly for launches bypasses the plan checks. Restrict access to the
account and counter store. Use only reviewed commands without secrets in
arguments. Review the [capture limits and privacy model](migration-economics-v1.md).

```sh
node distribution/implement/cli.mjs capture-stop "$WINDOW" "$SESSION"
```

Compare actual coverage, input sizes, mix, seasonality, wrapper overhead,
upstream tests and independently verified output before attesting. Require
at least 30 successes per class, no failures and the existing duration and
freshness criteria. If review fails, retain the originals. Otherwise choose
a new private `REPORT` file. Record its SHA-256 as `REPORT_PIN` after creation.
Supply the plan and the original operator-approved pin
from the separate approval record. Never derive that pin from the report
or the capture directory.

```sh
node "$q/gate.mjs" report "$ROOT" "$STUDY" "$KEY" "$WINDOW" "$SESSION" "$CAPTURE" "$COSTS" "$COST_PIN" "$PLAN" "$PLAN_PIN" --coverage-and-outputs-reviewed > "$REPORT"
sha256sum "$REPORT"
python3 "$q/audit.py" "$ROOT" "$WINDOW" "$COSTS" "$REPORT" "$STUDY" "$REPORT_PIN" "$PLAN" "$PLAN_PIN"
```

The Node gate checks approvals, original receipts, session identity and the
closed SQLite counts. Python verifies the approved project, host, job
mapping, time window and price digest before recomputing costs, paired lower
quartiles, break-even, projections, blockers and selection using those pins.
The base case follows the [economic model](migration-economics-v1.md).
Zero recoverable compute, half discounted volume and double labor are
separate sensitivity checks. Inspect all four. An adverse result warrants
review. Never add independent job estimates together. A favorable base
result can only propose a pilot. No application routing changes automatically.
