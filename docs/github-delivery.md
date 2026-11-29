# GitHub publication and verification

The user authorized checking access and updating GitHub on November 28, 2026.
The public repository was empty, write permission and Actions were available,
and an atomic push created main and the two existing baseline tags. No force
push, tag movement, history rewrite or service deployment occurred.

- Repository: https://github.com/5675413-starfish-industries-5675413/RustBucket
- Implementation checkpoint: `444619c6cf381dc202fd0782a6a2362a1346b97a`.
- A tag: `041d5eaed0c1330e7dcde175afb576dc90ef49f0`.
- B tag: `8d3aa36d30137a3dde5ec7de3c352c96a36438ed`.
- Initial Linux correctness run: https://github.com/5675413-starfish-industries-5675413/RustBucket/actions/runs/46217032362
- Verification status: **PASS** on the exact implementation checkpoint.
  All 325 checks and the three-stage API/restart demo passed.

The pre-publication scan inspected 260 unique historical blobs: no personal
absolute paths, selected private-key/token patterns or blobs over 2 MB found.
This bounded scan is not a security audit. Large raw campaign artifacts remain
outside Git; scientific figures and reviewed evidence are included.

The Linux runner was Ubuntu 24.04.5, image `20261122.23.1`, with Node
26.13.1/npm 11.20.0, Rust 1.100.0 and Python 3.13.2. Actual commands were
`make verify test-bench test-report`, `make demo`, and the campaign dry run.
The workflow performed no k6 or performance measurement. Exact run metadata,
counts, commands and log hash are in [evidence/github-publication.json](evidence/github-publication.json).
The subsequent documentation/audit update gets its own normal push-triggered
CI run; the recorded implementation run above is immutable evidence.

The separate cargo-audit 0.23.0 scan completed with zero reported vulnerabilities
and one informational unmaintained chrono warning. Exact output and triage are
in evidence/cargo-audit-2026-11-28.json and dependencies.md. Frozen service code,
lockfiles and measurement results remain unchanged. See future-work.md for the
maintenance and controlled-host follow-ups.
