# M2 maintenance and frozen-build reproduction

M2 is Rust package 0.1.2, following separately recorded M1. Its only third-party
lockfile change is `pin-project-lite 0.2.17` → `0.2.19`. Upstream yanked 0.2.17 for
macro-check bugs fixed in 0.2.19; see the [upstream changelog](https://github.com/taiki-e/pin-project-lite/blob/main/CHANGELOG.md).
No service source, schema, HTTP contract, worker/queue/lifecycle behavior, or
shared external test was changed from M1. The earlier variants' code, audits,
build records and measured A/B tags remain immutable.

`caffeinate -i make verify test-bench test-report demo` passed **335 checks**:
252 Node, 11 Rust and 72 Python. This includes eight new real-clone tests for
frozen-checkout isolation, dirty/staged/new source rejection, tag/revision checks
and build failure propagation. Both unchanged 117-case external suites passed,
along with builds, schema/OpenAPI, format/lint/Clippy and the three-stage
TS → M2 → TS persistence demo. The independent calendar tests still cover all
2,932,897 supported dates. Additional production B → M2 → B handoff verified
five rows, boundary dates, Unicode/NUL, duplicate rejection and atomic rollback.

The December 3 cargo-audit 0.23.0 scan reports zero vulnerabilities and zero
warnings, with no suppression. That is point-in-time evidence, not clearance.
The inventory still has 67 third-party Cargo packages. Fresh release/source and
native-library metadata are recorded separately; both SQLite worker records
exactly match frozen B, and M2 has its own executable hash.

The first locked compile correctly rejected the stale local package-version
entry after the version bump. A normal Cargo check synchronized that entry;
all final build/test commands used the locked file. No dependency other than
pin-project-lite was upgraded, and no test was weakened.

[The frozen entrypoint](frozen-benchmark.md) allows current maintenance code and
historical A/B reproduction to coexist. It pins an independent comparison clone
to a9fe4b0, verifies both tags and source cleanliness, and delegates to the original
runner without changing its validity or binary-hash checks. It does not authorize
arbitrary new binaries as B or start a campaign during setup.

Fresh comparison builds matched both original tagged hashes on the verified
Mac. One TypeScript and one Rust smoke run passed, each independently matching
240 acknowledged rows. Original pair review confirmed deterministic input and
configuration equivalence; the campaign plan ran offline. These validate the
entrypoint, not performance. The historical campaign was not rerun.

See [gate evidence](evidence/maintenance-m2-gate.json),
[runtime](evidence/maintenance-m2-runtime.json),
[audit](evidence/maintenance-m2-audit.json) and
[inventory](evidence/maintenance-m2-dependencies.json). Candidate runtime metadata
records its parent commit and dirty state; source hashes identify the tested
contents. Actual [Linux implementation CI](evidence/maintenance-m2-ci.json) also passed
335 checks and the persistence demo. Final publication status is in progress.md and the
external maintenance delivery manifest. M2 has no performance measurements.
