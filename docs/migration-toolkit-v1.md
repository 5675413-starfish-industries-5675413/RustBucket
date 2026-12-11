# Reusable command migration verification — G1

Use this interface to check a replacement for a trusted local command-line
component. Commands can be written in any language; the included example replaces
TypeScript with Rust. The runner is available from a built RustBucket checkout,
not yet as a separately published package. It supports macOS/Linux process groups.

## Try the complete example

From this repository with the pinned Node/npm/Rust toolchains and `npm ci`:

```sh
make test-migration
make migration-example MIGRATION_RUN=work/my-first-migration
```

Use a new output directory for each run. The example compiles a Rust text-statistics
command, records the standalone TypeScript original, checks the replacement and
audits the evidence. Six invocations cover empty input, UTF-8 byte counts, ASCII
whitespace, file writes followed by a separate read process, missing files and
invalid arguments. Both implementations were authored for this example; it is
not third-party application qualification.

## Configure your project

Start with [`migration.json`](../examples/migration/text-stats/migration.json).
The required top-level fields are:

- `schema`: exactly `rustbucket/migration-cli-v1`.
- `project`: source project directory, relative to the configuration file.
- `original` and `candidate`: `command` as an argv array, and `sources` as a
  nonempty list of project-relative files to fingerprint. Include imported code,
  generated executable scripts, lockfiles and configuration that affect behavior.
- `obligations`: unique identifiers for the behaviors the scenarios cover.
- `timeoutMs`: 10–60,000 ms per invocation; `maxBytes`: 1–1,048,576 bytes each
  for combined stdout/stderr, total scenario file snapshot and stdin.
- `scenarios`: unique IDs, `covers` obligation IDs, initial `files`, and ordered
  `steps`. Each step supplies literal `args`, UTF-8 `stdin`, and `expect` containing
  `code`, exact `stdout`, exact `stderr` and all expected regular `files`.

Commands support `{project}` for the resolved project directory and `{node}` for
the current Node executable. The executable may otherwise be an absolute path or
a name resolved through absolute PATH entries. There is no shell expansion.
Build explicitly before recording/checking; the runner never guesses or runs
package installation/build hooks. The original can be recorded before the
candidate exists, although its intended configuration is required.

Every scenario gets a fresh working directory under its evidence directory.
Every step starts a new process; files persist between steps in that scenario.
Different scenarios and original/candidate runs have separate directories.
Applications must read test inputs from stdin/argv/the working directory and use
that directory for observed file effects. Do not point the commands at production
state. The inherited environment is limited to PATH plus fixed C locale/UTC and
scenario-local HOME/TMPDIR; other application settings need an explicit reviewed
wrapper. Output and evidence may contain everything the tested application prints
or writes, so use synthetic fixtures and keep artifacts private as needed.

```sh
npm run build
node dist/scripts/migrate.js record /path/to/migration.json work/original-v1
node dist/scripts/migrate.js check /path/to/migration.json work/original-v1 work/rust-attempt-001
node dist/scripts/migrate.js audit work/rust-attempt-001
```

`record` first requires the original to satisfy the independently written
expectations. `check` rejects a changed contract or original fingerprint before
running the candidate. Candidate commands/sources may change between attempts.
The original source list, expectations, cases, limits and obligation mappings
remain frozen. To change them, explicitly create a new version and baseline.

Successful invocations exit 0; mismatches, timeouts, signals, output overflow,
missing executables, unsupported file effects and invalid evidence exit nonzero.
Existing output directories are never overwritten. Valid configurations receive
an atomic `report.json` with `running`, `failed` or `passed` state. Interrupted runs
do not become passes. SIGINT/SIGTERM during an invocation terminates its process
group and records a failed run; SIGKILL cannot be intercepted. Configuration parsing errors occur before run creation.

## Evidence and limitations

The report contains the configuration, executable/source fingerprints, platform,
base64-encoded stdout/stderr/file bytes, ordered observations, and mismatches.
Replacement reports embed their baseline. `audit` checks content hashes, the
complete ordered sequence, independent expectations and baseline equality; it
does not merely trust the stored `passed` flag. It reads the recorded snapshots,
not later edits to the scratch `cases` directory. Preserve reports as the evidence.

Hashes detect corruption/drift; they are not signatures or protection against an
author rewriting both the evidence and its hash. Only declared source files and
the resolved executable are fingerprinted. Shared libraries, undeclared imports,
external services and the whole OS are not frozen. The tool runs trusted programs
with the caller's permissions; process groups, time limits and scratch directories
are not a filesystem/network/CPU/memory sandbox. Programs that escape their process
group or write elsewhere are outside this isolation model.
The runner terminates remaining group members when the top-level command exits;
daemonized/background-service behavior is not a supported CLI-v1 contract.

V1 compares regular-file bytes, not permissions, ownership, timestamps, empty
directories or semantic database contents. Symlinks and non-regular files fail
explicitly. Use a future independent database adapter for SQLite: byte equality
of live database/WAL files is not a substitute for persistence verification.
Input/expected strings are UTF-8; arbitrary non-UTF-8 fixtures need a future binary
fixture format. Comparison is byte-exact without normalization or error suppression.
At most 100 scenarios, 20 steps each, 1,000 file/directory entries per snapshot and
16 MiB of observation data are accepted per run; overflow fails.

An obligation mapping proves that a declared item has a scenario, not that the
scenario fully exercises it or that the inventory is complete. A pass means this
recorded contract passed, not that every application behavior is equivalent.
There is no translator, profiler, N-API bridge, GUI migration, production routing,
deployment or performance recommendation in G1. A separate
[G2 HTTP/state adapter](migration-http-v1.md) now supplies configurable server
lifecycle and independent state inspection; it does not change G1's file-byte contract.

The [product plan](MIGRATION_PRODUCT_PLAN.md) specifies subsequent gates, and the
[upstream review](rust-anything-product-review.md) explains the Rust-Anything
architecture behind this direction. The existing service experiment is preserved.
