# Next engineering work

The original service implementation and exploratory Mac comparison are complete.
M2 addresses the newly yanked dependency and adds isolated frozen-build
reproduction; [maintenance verification](maintenance-m2.md) records its gate.
No new performance campaign or service deployment is included.

1. **Maintenance adoption:** finish PR review and actual Linux correctness CI,
   then adopt M2 on main while retaining the immutable A/B tags and comparison
   checkout. Current service commands build M2; `bench-frozen-*` commands build
   historical A/B. M2 has no performance claim.
2. **Controlled performance evidence:** a dedicated Linux x86_64 host remains
   unavailable. Prepare and record CPU, memory, filesystem/storage, power and
   generator environment before establishing new build provenance, calibration
   and a precommitted campaign protocol. CI timing is not benchmark evidence.

Public deployment remains outside the MVP. No authentication/TLS service or
operational rollout is included. Do not silently update frozen dependencies or
relabel the completed campaign when maintaining the current service.
