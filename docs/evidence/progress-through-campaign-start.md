# Verified progress

## Current state

Phase 5 is **IN PROGRESS**. The host now reports AC Power (52%, charging),
and the already-approved `mac-exploratory-001` campaign has started at frozen
checkpoint `ea34d099fa2a88adf40d03e12afb74ddc314ea3e`. Its correctness preflight
runs before any measurements. This supersedes the earlier AC blocker recorded
below. No outcome or completion is claimed until the actual manifests pass.
Both baseline tags and frozen service/benchmark code are unchanged. Reporting
and audit additions remain uncommitted; no push or deployment has occurred.

| Phase | Status | Verified evidence |
|---|---|---|
| 0 environment/setup | PASS | Pinned tools, repository inspection and doctor records |
| 1 contract/harness | PASS | Frozen specification, schema and external harness |
| 2 TypeScript A | PASS | 137 checks; tag baseline/typescript-v1 at 041d5ea |
| 3 preliminary A measurement | PASS | Repeated verified real runs; checkpoint 3b1a657 |
| 4 equivalent Rust B | PASS | 128 checks; tag baseline/rust-equivalent-v1 at 8d3aa36 |
| 5 A/B experiments | IN PROGRESS | Approved campaign started; correctness preflight first |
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

The 37 checkpoint files are listed in `docs/evidence/campaign-freeze-files.txt`.
Full rates, SLO, commands, controls and limitations: `docs/campaign-review.md`.
Approved checkpoint completed: `ea34d099fa2a88adf40d03e12afb74ddc314ea3e`
(`Freeze calibrated recorder and exploratory campaign protocol`). The first
attempt to commit was not executed because automatic approval review hit a usage
limit; the authorized retry succeeded on November 17. No further Git approval is
needed for this checkpoint or the already-approved campaign.

Next: connect AC power, recheck from the host execution environment, then run
`make bench-ab CAMPAIGN_ID=mac-exploratory-001` with pinned tools. Collect all real
trials, regenerate replicated plots/tables, and only then assess the Phase 5 gate.
The user confirmed AC connection, but macOS has not recognized external power. This is a predeclared measurement
control; the workload, SLO and measurement gates have not been changed.

Risks: uncontrolled local thermals/load, unavailable thermal telemetry, native
SQLite compile-option differences, sampled peaks and 1ms client timing resolution.
This is a Mac exploratory campaign, not the planned canonical Linux comparison.
Cargo audit remains unavailable; dependency inventory is not a security clearance.
No performance winner or migration recommendation is supported by completed
replicated evidence yet. No Rust C optimization, final CI pass or final completion
claim is made.


## Resume readiness check

- `make doctor` with the installed pinned toolchain paths: exit 0; Node 26.13.1,
  npm 11.20.0, Rust/Cargo 1.100.0, k6 2.4.0 and Python 3.15.2 present.
- The existing virtual environment imports psutil 7.2.2 and matplotlib 3.11.2.
  Both production builds and node_modules exist. Free disk: 276.7 GiB at check.
- `git diff HEAD --exit-code -- bench Makefile`: exit 0; committed campaign
  implementation/settings are unchanged. Both baseline tags still match.
- `results/raw/mac-exploratory-001` does not exist; the identifier remains unused.
- The latest 286-check verification is the saved pre-campaign result, not a new
  test run. The campaign reruns correctness before collecting measurements.
- `.github/workflows/ci.yml` and `docs/final-report.md` do not yet exist. They
  remain required later deliverables; no CI or final-report completion is claimed.

Resume instructions with exact local toolchain setup are in the delivery artifact
`../outputs/RustBucket-resume.md`. No dependency reinstall or new approval is
needed to start the approved campaign. The only observed start blocker is macOS
recognizing external AC power in the actual host execution environment.


## Evidence-audit milestone while campaign power is blocked

PHASE: 5, independent evidence verification. STATUS: PARTIAL; collection remains
BLOCKED on host AC recognition. No campaign trial has started.

Implemented a read-only audit in `scripts/audit-benchmark-evidence.py`, documented
in `docs/evidence-audit.md`, with seven adversarial checks in
`tests/report/test_evidence_audit.py`. It validates recorded artifacts, identity,
controller references and validity fields; reopens valid-run databases through the
independent reviewer; preserves invalid classifications and failure reasons.
It does not certify campaign completeness or statistical sufficiency.

Commands actually run:
- `.venv/bin/python tests/report/test_evidence_audit.py`: exit 0, 7/7 passed.
- `.venv/bin/python scripts/audit-benchmark-evidence.py --controller
  results/raw/rate-calibration-001 results/raw/rate-v3-500-a-001
  results/raw/rate-v3-500-b-001 --output ../outputs/RustBucket-evidence-audit-001.json`:
  exit 0; all eight selected runs' evidence verified.
- The same audit script over all 43 directories containing measurement manifests,
  output `../outputs/RustBucket-evidence-audit-all-001.json`: exit 0; 688 artifact
  hashes verified, 36 valid measurements independently rechecked against SQLite,
  1,470,250 exact acknowledged-event matches. Seven invalid measurements remain
  invalid; their hashes were checked without a fresh database assertion.
- `git diff HEAD --exit-code -- bench Makefile` and both service/contract baseline
  diffs: exit 0. `git diff --check`: passed. No service tests were rerun because
  this change only adds offline audit tooling and documentation; the latest full
  suite remains the previously recorded 286 checks, separate from these seven.

Evidence: `docs/evidence/phase5-evidence-audit.json` records every selected run,
manifest hash, scope, original measurement status and verification result. These
are real historical run artifacts, not fabricated campaign data. Hashes detect
inconsistency, not coordinated rewriting of manifests and artifacts.

Next: when host macOS reports AC Power, execute the already-approved frozen
campaign. Reporting additions do not change bench/ or Makefile and do not require
another pre-measurement checkpoint. This audit does not close the Phase 5 gate;
replicated collection, matched comparisons, uncertainty and final figures remain.


## Replicated-report tooling milestone

PHASE: 5. STATUS: PARTIAL; full collection is still BLOCKED on AC power.
The user explicitly chose to **keep the AC requirement** after the latest host
check reported Battery Power at 59%, discharging. No battery protocol was created.

Implemented `scripts/report-replicated-pairs.py`, six regression tests in
`tests/report/test_replicated_pairs.py`, and `docs/replicated-report.md`.
The tool rejects duplicate/overlapping/invalid trials and cross-trial changes to
profile, power, environment, recorder or per-variant binaries. It rechecks raw
pair evidence before computing per-trial medians/ranges and exporting CSV/JSON
and PNG/SVG plots. Scope and failures remain explicit; no pooled-request
confidence intervals or full-campaign acceptance claim are made.

Commands/results:
- `.venv/bin/python tests/report/test_replicated_pairs.py`: exit 0, 6/6 passed.
- `.venv/bin/python scripts/report-replicated-pairs.py --pair
  results/raw/interleaved-mixed-smoke-001-01-typescript
  results/raw/interleaved-mixed-smoke-001-01-rust --pair
  results/raw/interleaved-mixed-smoke-001-02-typescript
  results/raw/interleaved-mixed-smoke-001-02-rust --output
  ../outputs/RustBucket-replicated-pilot-002`: exit 0. Four actual historical
  trials in two matched pairs; all remain `smoke-not-publishable`. Initial render
  001 is retained; render 002 improves axis scales and includes host/date labels.
- Source and all four output hashes verified; CSV has four trial rows; SVG parses;
  PNG visually inspected. `git diff --check` and the frozen bench/Makefile diff
  passed. No new measurement, source checkpoint, push or deployment occurred.

Evidence: `docs/evidence/phase5-replicated-report-check.json` and the delivery
folder above. The audit's seven tests and this tool's six tests are independent
of the earlier 286-check full service/tool verification; no new full-suite run
is claimed. Reporting additions are uncommitted and leave frozen measurement
code unchanged. Capacity curves/recovery reports and campaign completeness still
need full data. Next is the already-approved campaign when macOS recognizes AC.


## Latest campaign start diagnosis

The approved campaign remains at `ea34d09`; its frozen-code precondition passes,
`git diff --check` passes, and `results/raw/mac-exploratory-001` does not exist.
A fresh host `pmset -g batt` check reports Battery Power, 55%, discharging.
A separate host `ioreg -r -c AppleSmartBattery -a` read, parsed without printing
identifying fields, reports `ExternalConnected=false`,
`ExternalChargeCapable=false`, and `IsCharging=false`, with no adapter wattage
reported. The host is not detecting an external power connection; this is not
merely a campaign status message. No power settings were changed.

The user retained the AC requirement. The next action requires a working external
power connection recognized by this Mac; then recheck and launch the already-
authorized campaign. No further Git approval is required to launch it. No new
measurement or full-suite test run occurred during this diagnosis.
