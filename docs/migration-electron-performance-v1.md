# G6.7 · Should LosslessCut switch interval processing to Rust?

**Keep TypeScript as the default.** The current Rust integration passed correctness
and rollback checks. It failed the speed criterion on both recorded workloads.
The added native package, platform verification and rollback obligations have
no demonstrated performance payoff here. Leave the Rust path available for
opt-in experiments. No production setting changed.

![Twelve paired changes per workload, all medians within one percent of parity](evidence/migration-electron-performance-v1.svg)

## Packaged application results

Elapsed times are milliseconds for a complete, warm detection job from the
main-process function call through FFmpeg completion and segment delivery.
Lower is better. Columns for each route give the median of 12 launch medians.
The change column uses the median of the 12 within-pair Rust/TypeScript ratios.
That distinction matters when individual launches vary.

| Workload | TypeScript | Rust | Paired change | Rust wins | p95 TS / Rust | Paired range |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Meeting video, 30 s | 164.69 | 165.43 | +0.53% | 5/12 | 176.67 / 179.12 | −6.45% to +6.76% |
| Recorded speech, 165 s | 172.30 | 173.34 | +0.74% | 5/12 | 181.98 / 189.30 | −8.16% to +5.05% |
| Dense audio, 300 s | 292.10 | 292.55 | +0.52% | 5/12 | 334.10 / 312.63 | −11.38% to +6.44% |

The [decision rule](../qualification/electron/performance/plan.json) was set before
the comparison. **Each** recorded workload must take at least 10% less time
at the paired median with Rust faster in at least 10 of 12 pairs. Job p95
and paired CPU may rise at most 5%, median sampled main-process peak RSS at
most 10 MiB and p95 excess timer delay at most 2 ms. The primary workloads
passed these resource and tail limits. Both missed both speed criteria.
The stress case's better p95 is worth recording but cannot substitute for
a primary result. Tail estimates use rank 35 of 36 jobs per route per workload.

The third to tenth ordered paired changes were −0.30% to +2.11% for video,
−2.34% to +3.13% for speech and −1.23% to +3.60% for dense audio.
All three include parity. These ranks give a 96.14% sign interval for a
median under independent, continuous, identically distributed pairs.
On one laptop with repeated files, caches and time dependence, treat them
as descriptive. These results do not establish a reliable sub-percent slowdown.

### Where the time goes

| Workload | Main CPU ms TS / Rust | FFmpeg CPU ms TS / Rust | Combined CPU change | Main RSS MiB TS / Rust | Timer p95 ms TS / Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Meeting | 5.21 / 5.43 | 1370 / 1369 | −0.12% | 208.71 / 211.58 | 1.51 / 1.39 |
| Speech | 5.88 / 6.19 | 719.5 / 718 | −0.08% | 208.79 / 211.74 | 1.47 / 1.59 |
| Dense | 68.51 / 76.02 | 1047.5 / 1046.5 | +1.71% | 208.87 / 212.09 | 1.14 / 1.12 |

FFmpeg does most measured CPU work. Both routes still launch it and perform
the same decoding and filtering. CPU sums user and system time across threads,
so it can exceed elapsed time. Combined change uses per-job sums before
pairing. The monitor uses Electron main-process CPU and RSS plus FFmpeg's
millisecond-resolution benchmark CPU. Renderer, GPU, whole-tree memory and
energy were outside scope. RSS is a 5 ms sampled high-water mark per job.
The timer statistic is p95 of each job's largest excess gap over 5 ms,
including the final partial interval. It cannot measure frame rate or input lag.

**Boundary diagnostic.** A separate synchronous replay of 4,096 deterministic
lines with 1,024 matches took 0.250 ms in TypeScript and 6.920 ms through
the current native integration. Median paired ratio was 27.57×, with Rust
faster in 0 of 12 pairs. This compares original parsers against adapter
validation, object construction, binding dispatch and Rust interval processing
together. It cannot attribute that gap to a single operation or to Rust in
general. No FFmpeg work occurs in replay. The dense scan also used 10.47%
more main-process CPU by paired median.

**Next engineering decision.** Stop this cutover. Profile the intended user's
long-file workloads first. If the application needs faster scans, examine the
FFmpeg workload and decoding settings separately. If profiling finds a main-thread
parsing bottleneck, test bounded batches against both current paths, preserving
ordered callbacks, cancellation, progress, final midpoint emission and fallback.
Require a fresh matched comparison and the [G6.6 gates](migration-electron-v1.md)
before adoption. There is no performance case here for translating the renderer
or generalizing to other applications.

## Scope and controls

- One exploratory run on an Apple M4 Pro, 14 logical CPUs, 48 GiB, macOS
  26.6.2 arm64. Battery 67% to 66%, power mode 0. Both power sources
  reported by pmset and IOKit agreed before and after every launch. No
  reported throttling, no direct thermal measurements. No AC-controlled
  claim or change to the original service campaign.
- [LosslessCut 3.70.3](https://github.com/mifi/lossless-cut/tree/89a3d70d40ef6deaae8b7e72c283917b2289374e)
  in one locally signed benchmark bundle, Electron 45.0.0, embedded Node
  24.22.0. Both arms use the same ASAR, native binary and FFmpeg. The
  benchmark copy initializes the renderer hidden and waits for readiness.
  Networking is disabled. Both arms add identical measurement hooks and
  remove FFmpeg benchmark lines from parsing. The control calls the original
  parsers directly. Startup, addon verification and fixture generation are
  excluded from timing. All 167 upstream tests with matching identities
  passed per route. No shipping binary or upstream tree changed.
- [Xiph FourPeople](https://media.xiph.org/video/derf/webm/FourPeople_1280x720_60.webm)
  becomes 30 seconds of 720p H.264 at 30 fps with three inserted black spans.
  [Whisper JFK speech](https://github.com/openai/whisper/blob/main/tests/jfk.flac)
  is repeated and edited into 165 seconds of FLAC with 15 pauses and 16
  midpoint segments. Seeded noise supplies 600 silence intervals in five
  minutes. These are controlled transformations of recordings and a synthetic
  stress case. They do not represent a production traffic sample.
- One excluded pilot pair. Twelve adjacent pairs of fresh profiles with
  alternating first route and six workload permutations repeated twice.
  One warm-up and three measured repetitions per launch for each workload
  and replay. 216 measured media jobs, 72 warm-ups, 24 additional TypeScript
  control/rollback jobs including 12 live Rust disables, and 72 measured
  replay passes. The accepted series had zero interruptions and zero skips.
- All 312 media jobs matched ordered segment hashes by workload and the
  independent per-frame FFmpeg metadata oracle within one microsecond.
  Progress was monotonic from 0 to 1. Timed Rust media jobs made 46,188
  native calls, with 147,456 further calls during timed replay. Native calls
  stayed at zero in TypeScript jobs. The oracle avoids both parsers but
  shares the detector, so it cannot establish FFmpeg's detection quality.
- Ten earlier failed attempts remain excluded, including FFmpeg exits,
  incomplete app output, termination signals and startup timeouts. The
  sender of SIGTERM is unknown. Window restoration was suppressed only
  for benchmark launches. The final protocol allows up to 12 confirmed
  signal interruptions, discards the whole affected pair and retains its
  original order on retry. All other failures invalidate the series. No
  earlier measurements enter the estimates.

## Reproduction and evidence

Use the [G6.6 prerequisites](migration-electron-v1.md#reproduce), an active
macOS desktop, a quiet machine, stable power and fresh output directories.
Prefer AC for a follow-up. The [media recipe](../qualification/electron/performance/media.mjs)
downloads two SHA-256 pinned recordings. Build and test before collection.
If the G6.6 directory already exists and passes its audit, omit the first command.

```sh
make migration-electron MIGRATION_ELECTRON=work/desktop-01
make migration-electron-profile MIGRATION_ELECTRON=work/desktop-01 MIGRATION_ELECTRON_PROFILE=work/profile-01
make migration-electron-profile-audit MIGRATION_ELECTRON_PROFILE=work/profile-01
```

For the original evidence, extract the separate RustBucket-G6.7-evidence.zip
into a fresh directory. Compare the archive, index and report SHA-256s with
the [gate record](evidence/migration-electron-performance-v1-gate.json).
Hashes detect changes against this reference. They provide no independent
attestation of the machine. The following commands run offline with Node
and Python. The plot uses an axis sized for this particular dataset.

```sh
unzip ../outputs/RustBucket-G6.7-evidence.zip -d work/evidence-01
make migration-electron-profile-audit MIGRATION_ELECTRON_PROFILE=work/evidence-01
node qualification/electron/performance/plot.mjs work/evidence-01/adoption/report.json > work/paired.svg
cmp work/paired.svg docs/evidence/migration-electron-performance-v1.svg
```
