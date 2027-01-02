# RustBucket offline migration pilot

Try a reversible TypeScript-to-Rust migration in a new directory. The kit
contains private CLI 0.16.0, its five bundled JavaScript dependencies and
source for the 20 crates locked by the Neon binding template. It includes
no prebuilt addon. Use macOS arm64 or Linux x64 with Node 26.13.1 and npm
11.20.0. A native trial also requires Rust 1.100.0, Cargo and a linker
already installed. Use a trusted shell and toolchain.

## Verify before running

Obtain the archive SHA-256 and the separate manifest pin from the trusted
delivery record. Compare the archive digest before extracting or running
the installer. Use a fresh private directory with a short path. Extract
the entire archive, including hidden files. On macOS, the following
commands use shasum and unzip. Linux can use sha256sum. Set ARCHIVE_SHA
to the **archive** SHA-256 and PIN to the **manifest** SHA-256 supplied
separately in the delivery record. Use a fresh shell in a new directory.

```sh
set -e
printf '%s  rustbucket-pilot-v1.zip\n' "${ARCHIVE_SHA:?}" | shasum -a 256 -c -
umask 077
unzip -q rustbucket-pilot-v1.zip -d kit
node kit/pilot.mjs verify "${PIN:?}"
```

The verifier checks every file against the pinned manifest. A digest does not establish who
authored a kit. Keep the original kit intact throughout use.

## Choose a path

For discovery with no native build, install into a new directory.

```sh
node kit/pilot.mjs install "$PIN" evaluation
export PATH="$PWD/evaluation/tools/node_modules/.bin:$PATH"
rustbucket doctor
rustbucket init /absolute/path/to/your/project onboarding > init.json
```

Review onboarding/assessment.json and onboarding/README.md before proceeding.
Keep output outside the application. No application code runs during init.
Inspect the full guide under
`evaluation/tools/node_modules/@rustbucket/migration/docs/migration-cli-v1.md`.

For the full trial, this one command installs the same CLI, generates Rust
from a small TypeScript trim function, compiles a release addon, checks
behavior, applies the patch to a disposable copy, verifies real native calls
and restores the original source.

```sh
node kit/pilot.mjs trial "$PIN" trial > trial-result.json
cat trial-result.json
cat trial/review.md
```

Keep the returned **receipt** digest outside the trial directory in a trusted
record. Use it as RECEIPT below. The read-only audit checks the receipt, source,
original tests, report, evidence, staged binding, native traces and output files
without executing the installed package or trial code.

```sh
node kit/pilot.mjs audit "$PIN" trial "$RECEIPT"
```

To replay the decision on a trusted installation, use the **evidence**
digest from trial-result.json as EVIDENCE_PIN.

```sh
trial/tools/node_modules/.bin/rustbucket implement audit-qualification trial/study/run/evidence.json "$EVIDENCE_PIN"
```

Install and trial require an unused destination with an existing parent outside
the kit. A failure leaves diagnostics in place. Never reuse a partial run.
The original files in study/base and restored study/app remain available.
Only the built-in fixture runs during trial. A passing trial verifies the
workflow on this host. It cannot justify a production migration.

## Using the installed tools

The install uses npm offline with scripts disabled and a new cache. For
additional trusted binding builds using the same locked crate set, set
CARGO_HOME to the absolute path of the installation's cargo-home directory,
CARGO_NET_OFFLINE to true and RUSTUP_AUTO_INSTALL to 0 in a dedicated shell.
Its config points at the extracted vendor directory. Keep that directory
at its original location. External projects, qualification downloads and
other dependency sets have separate prerequisites. Offline package settings
do not sandbox arbitrary application code.

## Inventory

inventory.json lists dependency versions, licenses, upstream digests and
two omitted Windows-only libloading test DLLs. The corresponding file
entries are omitted from the local vendor checksum list. Rust source files
and the binding lock are unchanged. The Neon license texts are in its
neon-macros sibling from the same upstream revision. JavaScript license
files are in the archived node_modules tree. RustBucket uses Apache-2.0.
