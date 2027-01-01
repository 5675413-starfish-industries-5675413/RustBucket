# Workload capture and migration economics

Private package 0.14.0 adds a decision after [strategy qualification](migration-strategy-v1.md).
A faster candidate can still cost more to own. The decision can veto a
qualified pilot. It cannot enable a rollout, promote a runner-up after
validation or convert a failed correctness check into a recommendation.

## Try an isolated rehearsal

Use the installed example in the strategy guide first. From that same
consumer directory, with its binaries on PATH, run these commands in a
fresh shell with the pinned Node available. Keep the directory private.
Each new window requires a new directory.

```sh
set -e
export PATH="$PWD/node_modules/.bin:$PATH"
sha() { node -e 'process.stdout.write(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex"))' "$1"; }
evidence=example/run/evidence.json
pin=$(node -p 'require("./result.json").pin')
costs=node_modules/@rustbucket/migration/examples/migration/economics/costs.json
rustbucket-implement capture-start window "$evidence" "$pin" --opt-in-rehearsal > opened.json
session=$(node -p 'require("./opened.json").pin')
rustbucket-implement capture-run window "$session" trim -- node example/base/run.mjs "  demo  " result.txt
rustbucket-implement capture-stop window "$session" > closed.json
capture=$(node -p 'require("./closed.json").pin')
set -- "$evidence" "$pin" window/capture.json "$capture" "$costs" "$(sha "$costs")"
rustbucket-implement economics "$@" > economics.json
rustbucket-implement audit-economics economics.json "$(sha economics.json)" "$@"
```

The rehearsal retains the original, reports costs and suppresses volume
projections. Keep returned pins independently for later verification.
The last command recomputes the historical report at its original time.
Run `economics` again for a fresh decision. Review inputs from trusted
sources. A digest is an integrity check, not proof of provenance.

## Controlled qualification

Use a dedicated Linux x86_64 target with a stable release toolchain,
representative inputs, pinned dependencies, and disposable original and
working copies. Check out the application revision you intend to evaluate.
Run `rustbucket-implement check-environment` on that host. Review the
machine and readings, require an empty `issues` array, and independently
record the approved `reading.target` before the study.

```sh
rustbucket-implement qualify-controlled ADAPTER WORKSPACE NEW_DIR APPROVED_TARGET --dedicated > result.json
```

The flag is the operator's assertion of isolation. The fingerprint binds
platform, architecture, OS release, CPU model, logical and available core
counts, Node and V8 versions. It identifies a configuration, not a physical
machine. The guard rejects CI, missing AC telemetry, restricted CPU counts,
any CPU governor other than performance, missing or invalid CPU temperature,
temperatures over 80 °C or a one-minute load average above 0.5 per available
CPU. These are conservative toolkit defaults. A suitable server may lack
an exposed power supply or CPU thermal zone and fail this gate. Do not
spoof missing readings. No system settings are changed.

Readings bracket the study and each application invocation. Calibration
samples each size group and completion. Short spikes between readings can
be missed. The operator must exclude unrelated load and review the hardware,
power and cooling setup. Ordinary `qualify` records samples for exploratory
use. Only the controlled command can produce an eligible control receipt.
The original SQLite benchmark protocol remains separate.

## Capture an approved workload

Obtain operator consent and review your project's data policy first.
Use the controlled receipt and replace the rehearsal flag with
`--opt-in-production`. Wrap only the approved original commands. Use an
opaque job ID from that receipt for each matching workload class. The
wrapper runs the supplied executable directly, without a shell. Use trusted
commands and keep secrets out of command lines, which remain visible to the
OS. It does not authenticate the job's semantics. The operator must map
jobs accurately, cover the intended traffic, and avoid double counting.

Capture is off for every unwrapped command. There is no background agent
or upload. A new owner-only directory contains session metadata, a private
SQLite counter store and, after closing, a pinned summary. Metadata includes
timestamps, a random session identifier, a configuration digest, evidence
pin, job IDs, aggregate elapsed milliseconds, pending counts, successes
and failures. No command, arguments, environment values, input bytes or
output streams are written by the counter. The application itself retains
its normal behavior and access to inherited streams. Test overhead first.
The wrapper adds a Node launch and database transactions. Elapsed counters
only time the child. They are a coarse check on workload fit.

Use this for bounded CLI jobs on one host. The default limits are 16 classes,
1,024 concurrent jobs per class, 100 million launches per class, one day per
child for accounting and 90 days per window. Use a private local filesystem.
A session has to stay on one monotonic clock. Clock divergence beyond five
seconds invalidates the window. An opening or reservation error prevents
execution. A failed counter update after dispatch warns and preserves the
child exit status. Never retry an operation merely to fix telemetry.
Stop wrapping first, wait for pending jobs and then close. Crashes can leave
an unusable window. Preserve it for review and start a new window. Remove
the local directory under your retention policy when no longer needed.

## Cost assumptions and decision

Copy the example costs file and replace its illustrative USD amounts with
your loaded labor rate, avoidable compute rate, estimated implementation,
review, rollout and monthly maintenance hours, and incremental one-time
and monthly costs. Use `realizableFraction` for how much elapsed time
actually reduces billing. Set it to zero for fixed costs with no recoverable
capacity. Use `volumeFloor` to discount the observed rate for uncertainty.
Set `representative` and `outputsReviewed` true only after checking coverage,
seasonality, unchanged suites and independent persisted outputs.

- Require a production window of 7–90 days ending within 30 days, at least
  30 successful invocations per job, zero failures and mean child time
  between half the lower and twice the higher original training and
  validation medians. No extrapolation from rehearsals or short windows.
- Multiply observed successes per day by the decision horizon (1–1,095
  days) and volume floor, then round down. Idle time stays in the denominator.
- Use the smaller training and validation lower quartiles of paired
  elapsed time saved per launch, excluding warmups. Multiply by the
  avoidable hourly compute rate and realizable fraction. These are
  conservative scenario inputs, not statistical confidence bounds.
- Charge full elapsed qualification time through rollback replay to each
  standalone job at the compute rate. Include engineering, review,
  rollout, one-time charges and recurring costs prorated in 30-day months.
  Do not add standalone estimates together. Older receipts lack a full
  clock and only supply a diagnostic lower bound.
- Report break-even runs as cost divided by positive unit benefit rounded
  up. A null value indicates no positive saving or a count beyond safe
  integer range. A positive net over original is mandatory. If optimized
  JS was tested, Rust also needs positive incremental time and net savings
  versus JS. Shared qualification costs cancel in that comparison.
- Only the locked, validated strategy may advance to pilot review.
  `options` are diagnostics. Always check `selected` and `blockers`.
  An exploratory launch proposal alone does not clear this gate.

The model assumes stationary demand and linear marginal costs. It does
not monetize latency, revenue, reliability, licensing or incident risk
unless you include explicit cost allowances. Requalify after significant
application, workload or environment changes.
