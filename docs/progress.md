# Verified progress

## Current state — November 28, 2026

**Phase 5 PASS for the authorized exploratory Mac campaign; Phase 6 skipped by
explicit evidence-based decision; Phase 7 delivery PASS; GitHub published and Linux correctness CI PASS.** Canonical Linux testing
has not run. No general language-speed or capacity-winner claim is supported.
See [Phase 5 results](phase5-results.md) for commands, files, figures and caveats.

The pre-delivery base is `95eb7020ce707212a86966eed7dea24e6946a3fb` on `main`. Authorized checkpoints
`e09b560` and `95eb702` added analysis/guarded E3 and fixed CLI registration.
Both baseline tags remain unchanged: TypeScript `041d5ea`, equivalent Rust
`8d3aa36`. Frozen services, schema and shared expected behavior are unchanged.
This user-approved final delivery checkpoint adds reporting sources, figures, CI,
final documentation, guarded future reproduction tooling and Apache-2.0.
Its exact commit is the Git commit containing this completed progress record.
The subsequent user-authorized GitHub update published main and both baseline
tags. No deployment or history rewrite occurred. No benchmark remains running.

| Phase | Status | Evidence |
|---|---|---|
| 0 environment | PASS | Pinned tools, locks, doctor |
| 1 contract/harness | PASS | Frozen contract/schema, independent external suite |
| 2 TypeScript A | PASS | Verified tag 041d5ea; original 137-check gate |
| 3 preliminary A | PASS | Actual measurements before Rust; checkpoint 3b1a657 |
| 4 equivalent Rust B | PASS | Verified tag 8d3aa36; original 128-check gate and interop |
| 5 matched A/B | PASS, exploratory scope | 25 E1 pairs; frozen E2 search/confirmations; five guarded E3 pairs; independent audits/figures |
| 6 optional C | SKIPPED | No justified optimization experiment before resolving capacity/environment uncertainty |
| 7 final delivery | PASS | Local reproduction plus published checkpoint and actual Linux CI: 325 checks/demo passed |

## Verified campaign outcome

- 74 measured attempts: **72 valid, two retained invalid**. One additional CLI
  launch failed before measurement and is counted separately.
- E1: five matched pairs for each of five profiles; zero HTTP failures/drops.
  Rust's median steady RSS is 85.87–91.60% lower on this host; successful p95
  latency medians mostly match. Mixed-read POST p95: A 27 ms / B 28.85 ms.
- E2: confirmed tested rates A 750 / B 500 requests/s, five SLO passes each.
  A's valid 1,000 run failed the success SLO. B's 750 run had 65 generator drops
  and is invalid. **No relative capacity ranking or exact ceiling is established.**
- E3 v2: ten valid runs, each 71,000 requests and zero drops; all recovered in the
  first 5-second tail bin and stayed within recovery limits. Median non-success
  percentages were A 3.47% / B 7.15%, with wide overlapping per-trial ranges.
- Valid-run DB audits matched **18,413,260 acknowledged events**; separate invalid
  inspections matched 1,453,740 more without changing validity. E3's share is
  5,297,890 acknowledgments, independently checked across ten databases.
- Final continuation preflight: **286 checks** plus builds/spec/lint/format/Clippy;
  27 offline checks. Subsequent report work: **35 offline tests passed**. Seven
  continuation checks passed separately. Figure hashes, CSV counts, SVG syntax
  and rendered PNGs verified. Detailed checks are in `docs/phase5-results.md`.

## Provenance and limitations

The original E1 parent interruption remains unexplained and preserved. Original
E3 v1 missed one scheduled request and remains invalid. A separately versioned
zero-arrival executor guard fixed the boundary without relaxing the count gate.
The first guarded launch failed CLI registration before measuring; that record
is retained. The corrected E3 campaign stopped before pair five at its AC gate;
a reviewed continuation audited eight runs and executed only the last two after
AC returned and fresh preflight passed. All gaps/timestamps remain visible.

The E3 archive contains 201 verified files/13 directories. Original campaign and
continuation archives remain separate. Source and raw hashes are in
`docs/evidence/phase5-complete-summary.json` and archive manifests. Bulk raw data
and personal local paths remain outside Git. Earlier progress is preserved in
`docs/evidence/progress-through-recovery.md` and preceding history files.

Limits: Apple M4 Pro/macOS ARM64 only; differing native SQLite compile flags;
uncontrolled thermals/load and charging state; AC checked at boundaries, not
continuously; sampled peaks; 1 ms client timing; five independent repetitions;
censored capacity search. These data compare whole implementations, not languages.

## Phase 7 local acceptance

- Added correctness-only Linux CI with pinned official action commits, read-only
  permissions, finite timeout, locked installs, shared failure/interop tests,
  report tests and API/restart demo. The subsequent Linux run passed; no CI
  performance claim is made.
- Added a guarded full-campaign v2 plan and CLI default; E1/E2 unchanged, E3 uses
  the verified zero-arrival guard. Offline tests verify schedule preservation,
  launch failure/no-retry behavior and default dispatch. It has not been measured
  as a new full campaign and must be committed before any future collection.
- Added README, final report, reproduction, claims matrix, AI workflow and
  dependency review; updated architecture/migration/methodology/limitations.
  Apache-2.0 was explicitly selected by the user; official text added as LICENSE.
- Fresh `caffeinate -i make verify test-bench test-report demo`: exit 0,
  **286 service/benchmark checks + 39 offline report/controller tests**, plus
  real TS → Rust → TS API/restart/independent DB demo. Builds, OpenAPI, lint,
  formatting and Clippy passed.
- First verification attempt was retained as failed: three TS readiness timeouts.
  Host log records 437 s of sleep during that run. The unchanged tests passed
  after temporary idle-sleep prevention; no timeout/assertion was relaxed.
- Separate clean source copy: no copied node_modules/dist/target/venv; locked npm
  install from local cache, new Python venv, fresh Rust/TS builds. `make doctor
  verify test-bench test-report demo` passed with the same 325 checks and demo.
  This was a local clone plus candidate overlay, not a committed release checkout
  or empty-machine network install. Both clean TS/Rust smoke runs passed; each
  used 10 s measured load and was explicitly non-publishable (battery power).
- npm audit exited 0 with zero known advisories. The subsequent cargo-audit scan
  reported zero vulnerabilities and one informational chrono maintenance warning. Inventory
  records 86 npm dependency entries and 65 Cargo packages with declared licenses.
  Physical source lines: TS 786 / Rust 1,496; not productivity evidence.
- Frozen services/contracts and both baseline tags remain unchanged. Source scan
  found no personal absolute paths, private-key/token patterns or files >2 MB in
  the candidate. This bounded scan is not a security clearance.

- Raw-to-report regeneration completed from the clean source copy: eight steps
  exited 0. Five E1 reports, capacity and recovery JSON exactly match the reviewed
  reports; 55 E1 comparison rows match; all nine PNGs are byte-identical to the
  previously visually reviewed figures. Verified 51 artifact hashes, CSV row
  counts and nine SVG documents. No measurements were rerun or relabeled.
- README curl flags/routes/payload passed against a temporary production service
  on an unused loopback port. The clean smoke pair passed independent comparison.
  No benchmark/test/report process remains running.

## Phase boundary evidence and next step

Exact changed files, commands/results, log hashes and remaining limits are in
`docs/evidence/phase7-gate.json`. Source/delivery inventories and raw verification
logs are supplied outside Git in the outputs delivery packages. The final report
is `docs/final-report.md`; the claims matrix is `docs/claims-to-evidence.md`.

The user approved the final local checkpoint and then requested the GitHub update.
Commit `444619c6cf381dc202fd0782a6a2362a1346b97a` and both unchanged baseline tags
were atomically pushed to the previously empty public repository. The outgoing
history scan checked 260 blobs without selected credential/personal-path matches
or blobs over 2 MB. This is a bounded scan, not a security clearance.

## GitHub and audit follow-through

[Linux CI run 46217032362](https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/46217032362)
passed on the exact implementation checkpoint: **325 checks**, production builds,
format/lint/Clippy/spec checks, TS → Rust → TS demo and offline campaign-plan
validation. Ubuntu 24.04.5/image 20261122.23.1; Python 3.13.2; pinned Node/Rust.
Commands: `make verify test-bench test-report`, `make demo`, campaign `--dry-run`.
Run metadata, commands and saved log hash are in `docs/evidence/github-publication.json`.
No k6 or performance campaign ran on CI.

Installed cargo-audit **0.23.0** in workspace-local tools. Actual command
`cargo-audit audit --json --db work/rustsec-advisory-db` exited 0: zero reported
vulnerabilities, one unmaintained chrono 0.4.45 warning (RUSTSEC-2026-0543).
The advisory database revision, output and explicit triage are recorded in
`docs/evidence/cargo-audit-2026-11-28.json`. No warning was suppressed and no
frozen dependency was changed. This is not a vulnerability-free claim.

The current follow-through changes only documentation and evidence. Its exact
files are listed in `docs/evidence/github-followthrough-files.json`. JSON/local
links, whitespace and protected baseline diffs are checked before committing;
its push triggers the unchanged Linux workflow again. No deployment, tag movement
or history rewrite is part of this work.

**Next engineering work:** replace chrono in a separately versioned maintenance
implementation with unchanged contract/date/recovery/interop acceptance, and
prepare a controlled Linux host if stronger performance conclusions are needed.
See `docs/future-work.md`. Neither task permits relabeling the completed Mac
campaign. No new long-running measurement or service deployment is underway.
