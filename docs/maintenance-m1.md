# M1: maintained UTC date conversion

M1 is Rust package 0.1.1 on `maintenance/chrono-replacement-v1`, based on the
published comparison checkpoint `a9fe4b08215db3b34df6fa135993efa65f9d403b`. It
replaces chrono 0.4.45 with exactly time 0.3.55, with default features disabled
and only `std` enabled. This resolves the informational chrono maintenance
warning without changing the frozen A/B source tags or their measured results.
M1 is not a performance optimization C, and no M1 benchmark has been run.

## Implementation

The strict ASCII UTC parser, supported years 1970–9999, fractional precision,
field limits and error mapping remain unchanged. Checked calendar/time
constructors now validate Gregorian components. UTC Unix seconds and the parsed
milliseconds form the stored integer; no floating-point conversion or local time
zone is used. Canonical output explicitly emits `YYYY-MM-DDTHH:mm:ss.SSSZ`.
Only `services/rust/src/validation.rs` changes production behavior internally.
Schema, transaction boundaries, SQLite settings, workers, limits and shutdown
remain untouched. Package version and Cargo.lock identify this separate variant.

[time's Date API](https://docs.rs/time/0.3.55/time/struct.Date.html) supports the
required Gregorian range; [OffsetDateTime](https://docs.rs/time/0.3.55/time/struct.OffsetDateTime.html)
provides checked Unix conversions. No permissive library string parser or local
offset feature is enabled. The unchanged external suite remains authoritative.

## Verification

- `cargo test --locked --test calendar_compatibility`: two tests passed. One
  enumerates all **2,932,897** supported dates using independent month-length/
  leap-year arithmetic and an epoch-day counter, checking parse and format at
  midnight/end-of-day plus impossible month-end dates. These are assertions
  within one test, not millions of independent test cases. The second checks
  exact fractional scaling and invalid forms without normalization.
- `caffeinate -i make verify test-bench test-report demo`: **327 checks passed**,
  including both unchanged 117-case HTTP/failure suites, existing native tests,
  schema/harness, interoperability, 21 measurement tests and 39 report tests.
  Builds, OpenAPI, formatting, lint and Clippy passed. The real TS → M1 → TS
  API/restart demo passed with independent SQLite inspection.
- An additional production **B → M1 → B** handoff passed using the retained B
  executable whose hash matched the baseline tag. It covered timestamp limits,
  leap dates, Unicode/NUL, duplicate rollback and exact five-row persistence.
  Its first ad-hoc driver attempt supplied an object where the existing harness
  requires serialized JSON; that driver failed before the POST. It was corrected
  to use the existing fixture serializer; no service or assertion was weakened.
- `node dist/scripts/record-maintenance.js docs/evidence/maintenance-m1-runtime.json`
  recorded the release/source hashes, compiler and native SQLite metadata. Both
  worker metadata records exactly matched frozen B (version, settings, flags).
  The binary differs from B. The recorder refuses to overwrite existing files.
- `cargo-audit audit --json --db work/rustsec-advisory-db` with cargo-audit 0.23.0
  on November 29 exited 0: **zero vulnerabilities and zero informational warnings**, with no
  ignored advisories. Database revision and lock hash are recorded. The resolved
  inventory contains 67 Cargo dependency packages versus B's 65; unchanged
  packages were not upgraded. This scan is point-in-time, not clearance.
- The unchanged benchmark runner's `verify_frozen('rust')` rejected M1 before
  building or measuring it. It cannot be relabeled as equivalent B.

Evidence: [gate and exact files](evidence/maintenance-m1-gate.json),
[runtime](evidence/maintenance-m1-runtime.json),
[audit](evidence/maintenance-m1-audit.json),
[dependency inventory](evidence/maintenance-m1-dependencies.json). Runtime metadata
was captured from the tested candidate before commit; source hashes identify its
contents, and the commit containing this record preserves those files.

## Successor

[M2](maintenance-m2.md) records the targeted pin-project-lite fix and isolated
frozen-build entrypoint. The M1 records above remain historical; use M2's evidence
for current maintenance status.

## Reproduction and adoption (M1 checkpoint)

With the pinned project tools/dependencies installed, run on this branch:

```sh
make verify test-bench test-report demo
# Record new correctness provenance without overwriting reviewed evidence:
node dist/scripts/record-maintenance.js work/m1-runtime-new.json
```

On macOS, prefix verification with `caffeinate -i` when idle sleep is possible.
The unchanged Linux workflow passed **327 checks**, the three-stage demo and
offline campaign validation at implementation commit `5ba2799`. See the
[actual CI evidence](evidence/maintenance-m1-ci.json).

A [December 3 audit refresh](evidence/maintenance-m1-audit-2026-12-03.json) reports
zero vulnerabilities and one new yanked-package warning for inherited
`pin-project-lite 0.2.17`. The [upstream changelog](https://github.com/taiki-e/pin-project-lite/blob/main/CHANGELOG.md)
marks it yanked for macro-check bugs fixed in 0.2.19. This finding requires a
separately verified dependency revision before adoption; the earlier scan is
historical, and no exposure assessment or current clean-audit claim is made.

Keep the main comparison checkout at a9fe4b0 for historical A/B reproduction,
with both baseline tags and original raw archives. Do not use `make bench-ab` or
`bench-smoke --variant rust` from this maintenance branch: their frozen B guard
intentionally rejects it. Adopting M1 on main would first require an explicit
version-aware benchmark entrypoint preserving checkout/build of the original B.
This PR therefore remains a separate reviewable maintenance branch. Any future
M1 performance measurement needs its own reviewed provenance/protocol and must
not be pooled with the completed A/B campaign.

Controlled Linux performance work still needs a dedicated host and precommitted
protocol. GitHub-hosted CI is correctness evidence only. No deployment occurred.
