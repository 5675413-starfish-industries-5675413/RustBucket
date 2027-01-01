# G6.6 · LosslessCut desktop qualification

RustBucket migrated the background interval processing in
[LosslessCut 3.70.3](https://github.com/mifi/lossless-cut/tree/89a3d70d40ef6deaae8b7e72c283917b2289374e).
The original [parser](https://github.com/mifi/lossless-cut/blob/89a3d70d40ef6deaae8b7e72c283917b2289374e/src/main/ffmpegUtil.ts)
and [job orchestration](https://github.com/mifi/lossless-cut/blob/89a3d70d40ef6deaae8b7e72c283917b2289374e/src/main/ffmpeg.ts)
supply a measurable boundary with existing tests and a packaged path to real media jobs.
The pinned project declares GPL-2.0-only. Its original source, notices, license
and Yarn lock remain in the downloaded tree. This is an independent local
qualification. There has been no release, store submission or upstream change.

## What moves

The [Rust function](../qualification/electron/component.rs) parses FFmpeg
blackdetect and silencedetect diagnostic lines, validates intervals, handles
negative silence offsets, applies time offsets, and returns either boundary
segments or consecutive midpoint segments including the final tail. The
[typed contract](../qualification/electron/contract.ts) carries the previous
midpoint explicitly. Concurrent jobs have separate state. The component has
no global cursor and performs no writes.

FFmpeg continues to decode and detect media events in child processes. The
Electron main process calls the synchronous Rust parser on each relevant
stderr line and owns progress, cancellation, file access and callbacks. The
renderer, timeline, FFmpeg filters and media algorithms are unchanged. This
does not move the whole job to a new worker or establish a performance gain.

The adapter is opt-in. Five independent fixture expectations must pass
against both implementations before dispatch. A missing or changed artifact
keeps TypeScript active. Oversize or ill-formed values go to TypeScript before
dispatch. A thrown native call is propagated without replay, and later calls
use TypeScript. In-process native crashes remain outside this guarantee.
The adapter, job integration and renderer-ready probe live in an isolated
copy. See [generated changes](../qualification/electron/overlay.mjs).

## Reproduce

Use Apple Silicon macOS with a logged-in desktop session, Xcode command line
tools, Node 26.13.1, npm 11.20.0, Rust 1.100.0 with Clippy and rustfmt,
curl, tar, ditto, codesign and the RustBucket checkout dependencies. Allow
several GB for builds, caches and separate app bundles. GitHub, npm and
Cargo downloads may be required. The pinned Yarn binary comes from the
verified source archive. The run opens and closes application windows using a
temporary profile with application networking disabled. Use a fresh directory.

```sh
make migration-electron MIGRATION_ELECTRON=work/desktop-01
make migration-electron-audit MIGRATION_ELECTRON=work/desktop-01
```

The first target includes the audit. The second target only reads existing
evidence and tests detection of changed records. It starts no desktop app.
Retain the original working directory for the audit because Vitest records
absolute filenames. The [phase record](evidence/migration-electron-v1-gate.json)
includes the verification commands, source pins, observations and hashes.

| Relative path in the run | Contents |
| --- | --- |
| `source/` | Pristine source tree at the verified archive digest |
| `app/` | Isolated build tree with the original main sources restored at the end |
| `migrated-main/` | Exact main source tree used for the candidate |
| `node/`, `desktop/` | Generated bindings and original build receipts |
| `desktop-checks/LosslessCut-local.zip` | Ad-hoc signed local app with the embedded smoke test |
| `desktop-checks/Clean install/` | Copy extracted from the ZIP and launched by the verifier |
| `absent/` | Separately signed negative control without the native addon |
| `summary.json`, `desktop.json` | Test identities, source inventory, package hashes, calls and observations |

## Run the local build manually

Use an isolated profile and test media. These commands assume the example
directory above. Quit the first instance before starting the second.

```sh
bin="$PWD/work/desktop-01/desktop-checks/Clean install/LosslessCut.app/Contents/MacOS/LosslessCut"
profile=$(mktemp -d)
RUSTBUCKET_INTERVALS=rust "$bin" --disable-networking --user-data-dir="$profile" --config-dir="$profile"
RUSTBUCKET_INTERVALS=typescript "$bin" --disable-networking --user-data-dir="$profile" --config-dir="$profile"
```

Only the exact value `rust` requests activation. Unset the variable or select
TypeScript and restart for operational rollback. The automated test also
disables the binding between jobs in a running process. The qualification
switch `--rustbucket-qualify` is for the test runner, which supplies a
synthetic fixture and checks the result after the renderer signals readiness.

## Why there are two builds

The unmodified upstream test runner uses Node 26.13.1. Electron 45.0.0 embeds
Node 24.22.0. Each uses the same G6.4 generator and Rust component with a
separate runtime receipt. The unbundled Electron runtime executes the build
script in Node mode. The packaged app executes normally with upstream Electron
fuses, ASAR integrity validation and the native addon outside ASAR. The G6.5
Node package policy is unchanged. This is a checkout workflow, separate from
the private 0.4.0 npm tarball.

An initial package test correctly fell back because signing changed the addon.
The final workflow verifies the compiler digest, ad-hoc signs the packaging
copy, records its signed digest and pins the resource contents in the main
bundle. The app packager leaves this already signed file intact. The run checks
the addon and both bundles with codesign, including the extracted install.
The local build uses a distinct app ID, omits file associations, skips native
dependency rebuilding, and disables notarization and publishing.

## Acceptance and limits

The driver checks the exact 19 test files, test names, snapshots and fixtures.
It runs the original Vitest suite before migration, with native execution,
with native dispatch disabled, and after restoring the main source tree.
The deterministic comparator exercises 4,100 transitions against the upstream
parsers and independently calculated interval expectations. The desktop gate
runs 32 FFmpeg scans over a five-second synthetic fixture. It checks the two
known black spans, the two silence spans, midpoint splits, final tails, progress
events, source media integrity and ownership across four starts. The negative
bundle retains the same ASAR as the full build.

The package is for local testing on macOS arm64. Ad-hoc signing does not
provide a Developer ID or notarization. No Linux, Windows, Intel Mac, installer,
public distribution, exhaustive codec coverage or speed claim is established.
