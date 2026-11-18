# Verified progress

## Current state

Phase 5 is **PARTIAL**. Calibration and campaign tooling are verified; the
replicated campaign has not started. A pre-results local commit needs explicit
user authorization, and the prepared campaign requires AC power. The latest power
check reports AC Power; the controller rechecks it before every trial. No push, deployment or history rewrite occurred.

| Phase | Status | Verified evidence |
|---|---|---|
| 0 environment/setup | PASS | Pinned tools, repository inspection and doctor records |
| 1 contract/harness | PASS | Frozen specification, schema and external harness |
| 2 TypeScript A | PASS | 137 checks; tag baseline/typescript-v1 at 041d5ea |
| 3 preliminary A measurement | PASS | Repeated verified real runs; checkpoint 3b1a657 |
| 4 equivalent Rust B | PASS | 128 checks; tag baseline/rust-equivalent-v1 at 8d3aa36 |
| 5 A/B experiments | PARTIAL | Verified pilots/calibration; full campaign not run |
| 6 optional C | NOT STARTED | No Rust tuning before completed A/B evidence |
| 7 final CI/report audit | NOT COMPLETE | Final report, CI and complete evidence audit remain |

Approved measurement checkpoint: `51c08567365fc074c5b7321f167e4b481971ab57`.
Both baseline tags and all frozen service/shared-test sources remain unchanged.
Detailed earlier commands, failures/fixes and phase boundaries are preserved in
`docs/evidence/progress-through-calibration.md` and their original Git commits.

## Latest verification and actual measurements

- `make verify test-bench`: exit 0; **286 checks** (265 service/schema/harness/
  interop + 21 measurement-tool), zero failed/skipped. Builds, OpenAPI, lint,
  format and Clippy passed. Log: `docs/evidence/pre-campaign-verification.txt`.
- `bench/runner/calibrate.py --campaign-id rate-calibration-001`, then the same
  command with rate-calibration-compact-001: both swept 100/250/500 on A and B.
  Both variants valid at 100/250; 500 invalid under the unchanged CPU gate.
  Failures remain invalid; the scripts returned 1 with complete calibration records.
- `k6 run --no-usage-report --quiet --log-format=raw --console-output
  work/ledger-cost-probe.ndjson work/ledger-cost-probe.js`: actual isolated
  byte-loop vs native-hash probe; independently checked payload/hash. Evidence
  `docs/evidence/ledger-cost-probe.json` and `ledger-cost-probe-source.txt`.
- `bench/runner/run.py --variant typescript --profile mixed-80w-20r --calibration
  --rate 500 --run-id rate-v3-500-a-001 --pair c0500`, then Rust/b-001: both valid,
  15,000 measured requests each, no errors/drops, all 159,920 acknowledgments
  independently matched. Generator CPU 0.2723 / 0.2679 cores. The actual request
  sequence/initial DB match the original probes; no service tuning was involved.
- `bench/runner/run.py --variant typescript --profile recovery-tail --run-id
  recovery-v3-a-001 --pair r0001`, then Rust/b-001: both valid; overload observed,
  low-tail recovery passed at five-second resolution; exact persisted
  acknowledgments 328,880 / 329,280. Rolling generator CPU <0.56 cores.
- `bench/runner/pilot.py --campaign-id v3-preflight-PROFILE --profile PROFILE
  --pairs 1 --smoke` for write-small, write-batched, read-filtered, mixed-20w-80r:
  all eight underlying runs passed. Actual command arrays remain in manifests.
- Capacity-mode smoke on both (`--profile capacity-mixed --smoke --capacity
  --rate 20`, run IDs campaign-preflight-a-001/b-001, pair cf0001): valid and
  matched. Power source and synchronized wall/monotonic clocks are captured.
- `bench/runner/campaign.py --campaign-id reviewed-mac-campaign --dry-run`:
  configuration validated, **not executed**, maximum 76 full trials/14,060
  scheduled seconds. An actual uncommitted invocation was refused before creating
  a run directory. No full campaign or final capacity conclusion is claimed.

Recorder v3 keeps SHA-256 of the actual request body; independent reconstruction
checks every payload before exact SQLite verification. Old ledger formats remain
readable. The expensive interpreted byte-count loop was removed. Ledger parsing
is sampled separately from measured service traffic. No validity threshold was
loosened. Every failed run is retained. Latest comparisons are in
`docs/evidence/phase5-rate-v3-500.json`, `phase5-recovery-pair.json`, and
`campaign-smoke-preflight.json`.

## Review and next concrete step

Exact pending files: `docs/evidence/campaign-freeze-files.txt`.
Full rates, SLO, commands, controls and limitations: `docs/campaign-review.md`.
Prepared commit: `Freeze calibrated recorder and exploratory campaign protocol`.
After authorization and AC connection, create that local checkpoint, then execute
`make bench-ab CAMPAIGN_ID=mac-exploratory-001`. Collect all real trials, regenerate
replicated plots/tables, and only then assess the Phase 5 gate.

Risks: uncontrolled local thermals/load, unavailable thermal telemetry, native
SQLite compile-option differences, sampled peaks and 1ms client timing resolution.
This is a Mac exploratory campaign, not the planned canonical Linux comparison.
Cargo audit remains unavailable; dependency inventory is not a security clearance.
No performance winner or migration recommendation is supported by completed
replicated evidence yet. No Rust C optimization, final CI pass or final completion
claim is made.
