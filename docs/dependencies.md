# Dependencies and license review

**M1 branch update:** Rust 0.1.1 replaces chrono with pinned time 0.3.55 (`std`
only). The new lockfile has 67 Cargo dependency packages; its actual cargo-audit
scan reports no vulnerabilities or informational warnings. See
[evidence/maintenance-m1-audit.json](evidence/maintenance-m1-audit.json) and
[the separate inventory](evidence/maintenance-m1-dependencies.json). The original
frozen B inventory and warning below remain historical evidence, not M1 results.

The user selected Apache-2.0 on November 28, 2026. The root `LICENSE` is the
[official Apache text](https://www.apache.org/licenses/LICENSE-2.0.txt), without
invented copyright ownership. Frozen package manifests were not changed solely
to add metadata after measurement; the root license governs project source.
Third-party components retain their own license terms.

`scripts/dependency-inventory.py` reads npm's lockfile and offline locked Cargo
metadata. `docs/evidence/dependency-inventory.json` records every resolved
package, version and declared license: 86 npm lock entries (excluding workspace
links), 65 Cargo packages (excluding the local project). All these entries have
a declared license. Counts include development/build/optional/platform packages;
they are not deployed dependency counts or legal conclusions.

```sh
python3 scripts/dependency-inventory.py > work/dependency-inventory.json
npm audit --json > work/npm-audit.json
```

On November 28, the real npm audit exited 0 and reported zero known advisories.
Its dependency count uses npm's own counting semantics and differs from the
inventory's package-entry count. `docs/evidence/dependency-audit.json` preserves
the output. The subsequent cargo-audit 0.23.0 run exited 0 with zero reported
vulnerabilities and one informational unmaintained warning for chrono 0.4.45.
The exact database revision, lockfile hash, output and triage are in
[evidence/cargo-audit-2026-11-28.json](evidence/cargo-audit-2026-11-28.json).
No warnings were suppressed. This is a point-in-time result, not clearance.
Dependencies were not upgraded in either frozen baseline during this review.

CI action commits were resolved from the official `actions` repositories using
GitHub's tag-ref API. The workflow pins checkout v4.2.2, setup-node v4.4.0,
setup-python v5.6.0 and upload-artifact v4.6.2 by full SHA. It grants only
`contents: read`, avoids persisted credentials and does not execute measurements.
See [GitHub delivery](github-delivery.md) for the actual remote run. The runner
image is `ubuntu-24.04`, which is not immutable; the job logs preserve its image
revision and installed tool versions.

## Chrono maintenance warning

[RUSTSEC-2026-0543](https://rustsec.org/advisories/RUSTSEC-2026-0543.html) classifies
chrono as unmaintained, with no patched version. This is an informational
maintenance warning, not a reported exploitable vulnerability. RustBucket uses
chrono for checked Gregorian UTC conversion and canonical formatting; it does
not depend on chrono-tz. The warning remains relevant to future maintenance.

The measured B baseline remains immutable. The next maintenance change should
replace chrono in a separately versioned implementation, run the unchanged
Unicode/date/contract/recovery/interoperability tests and establish new build
provenance before making any measurements. Do not relabel the old campaign or
change its lockfile silently. See [future work](future-work.md).

## M1 follow-up status — December 3

The separately versioned chrono replacement is implemented and passed local and
Linux CI verification; see [M1](maintenance-m1.md). Its November 29 audit had no
warnings. The [December 3 refresh](evidence/maintenance-m1-audit-2026-12-03.json)
reports zero vulnerabilities and a yanked `pin-project-lite 0.2.17` warning.
Upstream documents macro-check fixes in 0.2.19. Address that dependency in a new
verified revision before adoption; do not mutate historical baselines or infer
absence of an affected path from a zero-vulnerability scan.
