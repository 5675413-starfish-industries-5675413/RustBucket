# Next engineering work

The planned local implementation and exploratory Mac comparison are complete.
Publication and remote correctness evidence are tracked in github-delivery.md.
No additional benchmark campaign or service deployment is running.

1. **M1 maintenance review:** the chrono replacement is implemented and locally
   verified on `maintenance/chrono-replacement-v1`; actual Linux CI also passed
   327 checks. The fresh December 3 audit reports inherited pin-project-lite
   0.2.17 yanked: address it in a separately verified revision (upstream fix
   0.2.19). Keep the PR draft until that and a version-aware frozen-baseline
   benchmark entrypoint are ready for main adoption. The main comparison checkout and A/B tags remain unchanged; no
   M1 performance claim or benchmark-runner bypass is introduced.
2. **Controlled performance evidence:** if stronger migration conclusions are
   needed, prepare a dedicated Linux x86_64 host with recorded CPU, memory,
   filesystem/storage, power and generator environment. Establish new reviewed
   build provenance and calibrate before committing a Linux campaign protocol.
   CI runners are suitable for correctness, not this performance comparison.

Public deployment remains outside the current MVP: no authentication/TLS service
or operational rollout is included. A dependency warning is not permission to
silently replace frozen dependencies, and successful CI is not proof of a
performance advantage.
