# Pre-results exploratory campaign review

> Historical record. The completed campaign is documented in [Phase 5 results](phase5-results.md); current delivery status is in [progress](progress.md).

The full campaign has **not run**. The configuration and controller are ready
for an authorized local checkpoint. This will preserve both baseline tags.

Current checkpoints: A `041d5ea`, Phase 3 `3b1a657`, B `8d3aa36`, measurement
checkpoint `51c0856`. No push or history rewrite has occurred.

## Verified calibration

- `make verify test-bench`: 265 service/schema/harness/interop checks plus 21
  measurement-tool checks passed; builds, OpenAPI, lint, formatting and Clippy
  passed. Log: docs/evidence/pre-campaign-verification.txt.
- Initial and compact-v2 100/250/500 rate sweeps: both backends valid at 100 and
  250; both 500 runs invalid under the unchanged generator CPU gate.
- Isolated probe identified the interpreted UTF-8 counting loop: 1,000 operations
  took 1735/1740/1745ms; native payload hashing took 5/5/4ms. Payload byte count
  and SHA-256 independently verified. This diagnoses tooling, not backend speed.
- Recorder v3 derives byte length from an independently reconstructed payload
  whose hash matches the actual HTTP body. The fresh 500-rate pair passed:
  generator CPU 0.2723/0.2679 cores, 15,000 measured requests each, zero drops or
  errors, 159,920 exact acknowledged events each. Inputs match the old probes.
- Both recovery pilots were valid, observed 429s, and met the recovery criteria
  from the first five-second low-load bin through the tail. Exact acknowledged
  events: 328,880 A / 329,280 B. Maximum rolling five-second generator CPU was
  0.5545 / 0.5490 cores. No instantaneous recovery-time claim is made.
- All remaining workload smoke pairs passed. The latest capacity-mode smoke
  also passed; native-binary hashes, active power source, and synchronized
  wall/monotonic sample clocks are recorded. It is not a capacity result.
- Dry-run validates 76 maximum trials. An actual attempt with uncommitted code
  was rejected before creating any run directory. No full campaign was started.

Old invalid runs remain invalid and archived. No service code, contract,
shared expected responses, admission limits or SQLite settings changed.

## Configuration proposed for the commit

Source: `bench/experiments/mac-exploratory-v1.json`.
Five independent trials per implementation, alternating AB/BA, for each row:

| Equal-load profile | Offered requests/s | Events per write |
|---|---:|---:|
| write-small | 20 | 1 |
| write-batched | 10 | 50 |
| read-filtered | 50 | n/a |
| mixed-80w-20r | 250 | 10 |
| mixed-20w-80r | 20 | 10 |

Each full trial uses 5s idle, 30s warmup, 120s measurement and 30s cooldown.
The separate capacity search uses the 80/20 workload with 256 generator VUs for
both backends, at 500/750/1000/1250 requests/s. Each variant stops at its first
invalid measurement or SLO failure. Its highest passing tested rate gets four
additional independent confirmations (five total including the initial trial).
All five must pass; there is no post-failure fallback selection. Passing every
listed rate establishes a tested lower bound, not the capacity ceiling.

Capacity SLO: HTTP success >=99%, successful POST p95 <500ms, GET p95 <250ms,
zero unexpected statuses/5xx, exact acknowledged persistence, and sampled service
RSS <=512 MiB. The RSS ceiling is a shared trial safety limit, not a universal
performance threshold. Sampled peaks can miss transients. Generator drops must
remain zero; mean generator CPU <0.8 cores, runner CPU <0.05 cores, sample gaps
<=500ms, and wall/monotonic discontinuity <=100ms. Existing gates were not loosened.

Five recovery pairs use the same 20→1000→20 profile with a 60s high section and
30s low tail (120s total). Recovery requires observed overload and at least 10s
of populated five-second bins with no failed requests and the latency criteria
above, sustained through the tail end. Rolling five-second generator CPU must
also stay <0.8 cores. No-overload and no-recovery outcomes remain explicit.

Maximum scheduled service time: **14,060 seconds (~3h54m)**, plus builds, database
verification and reports. No automatic retries replace invalid trials. Every
attempt retains an immutable directory and manifest; an invalid equal-load or
recovery measurement stops the campaign with partial evidence intact.

## Controls, limitations and start gate

The controller requires its reviewed code/configuration committed before running,
checks the exact A/B tags, verifies correctness first, and rejects changed common
environment/fixture/settings or per-variant binaries/native SQLite settings.
It records the actual loaded TypeScript SQLite native module hash. A temporary
`caffeinate -i` process prevents idle system sleep during the campaign and is
removed on exit; no persistent power setting is changed.

The prepared configuration requires AC power at startup and before every trial.
The most recent smoke recorded Battery Power for both variants; a subsequent
check now reports AC Power. Keep AC connected throughout the long run; the
controller rechecks before each trial and refuses non-AC operation. This is an
experimental control chosen for a long measurement, not a claim that battery
operation is unsafe. Thermal telemetry was unavailable from pmset, so these are
explicitly exploratory Mac results even with these controls. Native SQLite build
flags differ and remain disclosed. No controlled Linux result, winner claim,
completed final report or completed CI gate is asserted.

After approval, save `Freeze calibrated recorder and exploratory campaign protocol`
locally, then run `make bench-ab CAMPAIGN_ID=mac-exploratory-001` with pinned tools
on PATH and AC power. The controller must still produce real full-trial evidence;
the dry-run and unit checks are not substitutes for those results.

Exact pending paths: `docs/evidence/campaign-freeze-files.txt`. The temporary
idle-sleep assertion was also tested with an owned one-second process and exited
with it (exit 0); no persistent power setting was changed.
