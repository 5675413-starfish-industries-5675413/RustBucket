# Measurement methodology

A is frozen at baseline/typescript-v1 (041d5eaed0c1330e7dcde175afb576dc90ef49f0).
The runner refuses changed/untracked production or normative contract files,
rebuilds using the pinned compiler, and verifies every compiled JS hash against
the verified baseline. It never launches test executables or passes fault env.

Each run starts from its own offline-created SQLite file. Profiles declare
seed=12345, fixture hash, batch sizes, write/read percentages, offered rate and
preallocated VUs. The same pair ID/phase/profile/global iteration/event index
constructs IDs for future A/B pairing. Read/mixed profiles seed 100,000 exact
synthetic rows, checked after shutdown. No database is copied live.

k6 constant-arrival-rate drives ordinary profiles. An initial real smoke run
showed 201 iterations at 20/s for 10 seconds: k6 scheduled a boundary iteration
at exactly 10 seconds. That run remains invalid. The generator now logs but does
not send a request for indices outside [0, rate*seconds). The runner separately
records these boundary iterations, requires exactly the intended HTTP count,
reconciles all k6 iterations and http_reqs with its request ledger, and still
requires zero dropped_iterations. This fixes input-stream determinism rather
than accepting unmatched traffic. Ramping overload profiles report their actual
schedule/drops separately and are not interpreted as equal-workload E1 evidence.

Default preliminary run: 5s idle, 30s warmup, 120s measurement, 30s cooldown.
Smoke: 1s idle, 2s warmup, 10s measurement, 2s cooldown; never publishable. The historical preliminary rates were calibration inputs. Final rates and SLOs
were frozen separately before the replicated campaign.
Write-small begins at 20 requests/s, one event per transaction. Message templates
include short, medium, 1800-byte and multibyte Unicode strings, 32 services,
four levels and timestamp ties. No seeded randomness depends on VU assignment.

A separate Python runner samples service, generator and itself every 200ms with
psutil 7.2.2. RSS is bytes for the complete process including worker threads;
CPU is cumulative user/system seconds, reported as cores-equivalent over the
observed sample span. Max sample gap must be <=500ms; cost/missing samples are
recorded. Sampled peak can miss transients. Generator headroom gate is <0.8 core
(conservative for these low-rate pilots); runner overhead gate is <0.05 core.
These gates do not prove a high-load generator is calibrated. Final calibration validated these gates with the recorder used for the campaign.
Raw data retains all samples.

Latency is client wall-clock duration (1ms resolution), separated by method and
status. Successful latency excludes rejections but counts of every outcome are
shown alongside it. Throughput is acknowledged events / declared measurement
seconds; POST requests/s and GET requests/s are separate. Request-level raw
ledgers retain every acknowledged ID and exact synthetic values. A separate
Python SQLite connection after service stop checks integrity, exact accepted
rows, seed rows, absence of 429 rows, and ambiguous outcomes separately.

Manifests are atomic and initially invalid. All exceptions retain an invalid
manifest and raw files. Artifacts have SHA256s. Actual commands, timestamps,
monotonic phase offsets, binaries, native SQLite settings, host, power settings,
workload, fixture and process metrics are captured. Local host load and thermals
are uncontrolled. Historical smoke/pilot runs validate the comparison method and
remain preliminary; the completed campaign remains exploratory Mac evidence.
No statistical-significance or capacity-ranking claim follows from either.


B is frozen at baseline/rust-equivalent-v1
(8d3aa36d30137a3dde5ec7de3c352c96a36438ed). The runner verifies Rust source,
lockfile, toolchain and contract against that tag, rebuilds release mode without
the fault feature, and checks the binary hash recorded in the tagged evidence.
This hash is host/build specific; a different host needs its own verified build
provenance before measurements. A mismatch fails instead of accepting a new binary.

The pair checker reopens both stopped databases, verifies raw artifact hashes,
recomputes summaries and input-sequence hashes, and compares profile, fixture,
schema, initial database, host identity, tools, power settings, runner files and
SQLite settings/version. It rejects overlapping runs and fault-enabled services.
Compile-option differences remain explicit. This catches mismatched conditions;
it cannot establish that local thermal state or unrelated workload stayed fixed.

The exploratory orchestrator alternates AB then BA for each pair. Every run has
a unique directory, fresh DB and retained valid/invalid manifest. Pair IDs are
identical within each A/B pair and distinct across repeats. A failed run stops
the pilot; it is never silently replaced. A smoke pilot is not a full experiment,
and even five local pairs do not establish a controlled Linux result.


Calibration continuation uses the explicit 100/250/500 requests/s plan and short
10s warmup / 30s measurement windows. These are calibration probes, not final
trials. The original full-payload ledgers remain readable and immutable. The
first sweep passed both variants at 100 and 250; both 500 runs failed the existing
generator CPU gate. Failed runs are never relabeled after instrumentation changes.

Ledger version 2 tests a measurement-overhead hypothesis: avoid writing every
synthetic message twice (HTTP body and request ledger). k6 records SHA-256 of the
actual serialized request body, byte length, method, path, phase and iteration.
An independent Python implementation reconstructs each deterministic event and
UTF-8 body, checks that hash/length/method/path, then checks exact rows directly
in SQLite after process stop. It rejects a changed fixture, pair ID, payload,
route or schedule metadata. Response status/accepted count/latency remain raw.
This changes measurement tooling only; fresh A/B runs use the same recorder.
Old and new instrumentation runs are not silently pooled. Existing HTTP,
persistence, drop, sampling and CPU validity thresholds are unchanged.


Recorder v3 removes the per-character UTF-8 counting loop as well. The byte count
is derived from the independently reconstructed body only after its SHA-256
matches the body actually passed to k6 HTTP. A fresh 500 requests/s pair passed
with identical input sequences to the earlier failed probes and generator CPU
below 0.28 cores for each variant. This is a recorder calibration finding; no
old measurement is promoted to valid or pooled with the new instrumentation.

The final prepared protocol is bench/experiments/mac-exploratory-v1.json. Its
five E1 workload rates, capacity search/confirmation rules, SLO and repeated
recovery profile are fixed before the full campaign. See docs/campaign-review.md
for the complete proposal and runtime estimate. It was committed at ea34d09 and the completed evidence is in phase5-results.md.
Campaign setup verifies all shared tests/fixtures and inspectors against frozen
sources, hashes the actual loaded TypeScript SQLite native module, and rejects
changed common or per-variant environment/build settings across repetitions.
It requires AC power before each trial. Current thermal telemetry is unavailable;
this control does not turn the Mac into a controlled Linux benchmark host.

New process samples record wall and monotonic timestamps together, permitting
HTTP/RSS timeline alignment on this same-host experiment. A wall/monotonic step
above 100ms fails validity. Active power source is captured at both ends of each
run; changing source fails it. Earlier pilots recorded custom power settings but
not active source, another reason to keep them separate from the final campaign.

## Completed campaign and future reproduction

The final equal-load/capacity runs used recorder v3 and the committed v1 plan.
The original E3 deadline produced 70,999 of 71,000 intended requests and remains
invalid. Guarded E3 v2 appends a one-second zero-arrival executor stage while
retaining the 120-second offered schedule and all acceptance limits. Ten fresh
v2 runs passed, with five matched pairs. See recovery-scheduler-amendment.md
and phase5-results.md for launch failure, AC interruption and continuation.

Future full reproduction defaults to mac-exploratory-v2.json: E1/E2 unchanged,
E3 uses the verified guarded profile. This is a new orchestration version, not
a relabeling of historical measurements. Maximum scheduled time is 14,070 s
plus tests, builds, independent verification and analysis.

E1 summaries use medians and full ranges across five independent trials per
variant, not confidence intervals over individual requests. The percent delta
is 100*(B-A)/A; RSS lower is better. No percentile benefit is claimed when both
values are at the client clock resolution. E2 stops at first invalid/SLO failure
per variant, confirms the candidate with four more passes, and never substitutes
a lower candidate after a failed confirmation. E3 recovery is first qualifying
5-second tail bin sustained through the end, not instantaneous recovery.

Exact runtime/compiler/native metadata, source hashes, run order, UTC dates and
artifact inventories are in the raw manifests and phase5-results.md. The host
was M4 Pro/14 logical cores/48 GiB/macOS 26.6.2 ARM64; Node 26.13.1, npm 11.20.0,
Rust/Cargo 1.100.0, k6 2.4.0, Python 3.15.2. These whole-stack observations do not
prove an fsync bottleneck: comparable internal commit/queue traces were not
collected. See limitations.md for scope and uncertainty.
