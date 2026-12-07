# Next engineering work

The original service implementation and exploratory Mac comparison are complete.
M2 addresses the newly yanked dependency and adds isolated frozen-build
reproduction; [maintenance verification](maintenance-m2.md) records its gate.
No new performance campaign or service deployment is included.

1. **Maintenance and verification:** M2 passed local and actual Linux correctness CI
   and was adopted through [PR #2](https://github.com/5675413-starfish-industries-5675413/RustBucket/pull/2).
   Current service commands build M2; `bench-frozen-*` builds historical A/B.
   Preserve the tags/comparison checkout and keep future maintenance revisions
   separate from benchmark conclusions. M2 has no performance claim.
   Additional [gate self-tests and seeded differential checks](verification.md)
   now run in normal verification; they add correctness evidence only.
   [H1 process-harness maintenance](harness-maintenance-h1.md) reproduces and
   corrects the Mac F09 zombie-process cleanup race without changing contract
   assertions or deadlines. Its current gate/adoption is recorded in progress.md.
2. **Controlled performance evidence:** a dedicated Linux x86_64 host remains
   unavailable. Prepare and record CPU, memory, filesystem/storage, power and
   generator environment before establishing new build provenance, calibration
   and a precommitted campaign protocol. CI timing is not benchmark evidence.

Public deployment remains outside the MVP. No authentication/TLS service or
operational rollout is included. Do not silently update frozen dependencies or
relabel the completed campaign when maintaining the current service.
