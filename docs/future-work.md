# Next engineering work

The planned local implementation and exploratory Mac comparison are complete.
Publication and remote correctness evidence are tracked in github-delivery.md.
No additional benchmark campaign or service deployment is running.

1. **Dependency maintenance:** replace unmaintained chrono in a separately
   versioned Rust implementation. Preserve A/B tags and historical results; run
   the unchanged strict UTC/date, contract, recovery and interoperability suite.
   Record the new lockfile/build provenance. This is maintenance, not an inferred
   performance optimization or permission to relabel equivalent B.
2. **Controlled performance evidence:** if stronger migration conclusions are
   needed, prepare a dedicated Linux x86_64 host with recorded CPU, memory,
   filesystem/storage, power and generator environment. Establish new reviewed
   build provenance and calibrate before committing a Linux campaign protocol.
   CI runners are suitable for correctness, not this performance comparison.

Public deployment remains outside the current MVP: no authentication/TLS service
or operational rollout is included. A dependency warning is not permission to
silently replace frozen dependencies, and successful CI is not proof of a
performance advantage.
