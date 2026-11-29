# Limitations

The completed campaign is exploratory macOS ARM64 evidence. No controlled Linux
campaign has occurred. Linux correctness CI is tracked in github-delivery.md;
it is not a performance environment. A and B are entire stacks;
these measurements do not isolate programming-language effects.

- Host: Apple M4 Pro, 14 logical cores, 48 GiB RAM, macOS 26.6.2. Thermals,
  competing load, charging state and OS caches were not fully controlled. AC was
  checked at boundaries, not continuously. Interruptions and continuations are
  retained, not represented as one uninterrupted execution.
- Native service SQLite versions both report 3.54.1; compile options differ.
  CLI/Python versions are separate. See `evidence/sqlite-comparison.json`.
- Five independent repetitions provide limited uncertainty information. Ranges
  are descriptive, not confidence intervals. Client timing has 1 ms resolution;
  a recorded zero does not mean instantaneous work. RSS peaks are sampled at
  200 ms and may miss transients. The generator shares the service host.
- Rust's invalid 750 requests/s capacity run had generator drops. This censors
  the search; confirmed tested rates are not an A/B capacity ranking. The valid
  overload runs show higher median rejection percentage for Rust, with wide
  overlapping ranges. Successful-only latency does not erase rejected work.
- SIGKILL/restart tests prove tested process-crash behavior, not physical
  power-failure durability. SQLite/fsync relies on filesystem and hardware
  guarantees. Disconnects after admission may leave committed but unacknowledged
  events. Reconciliation requires bounded filters or direct operator DB access;
  v1 has no query-by-ID endpoint or pagination.
- Admission bounds counts and raw write bytes; it does not impose a fixed RSS
  cap. Parsed objects, runtime memory and SQLite caches have additional cost.
  The shared 512 MiB experiment safety gate is not a public traffic guarantee.
- No authentication, TLS, retention or public deployment. Default listener is
  loopback; internet exposure needs further design and hardening. Windows process
  teardown is unverified. Actual GitHub Actions status is recorded separately in github-delivery.md.
- Baseline binary hashes are build/host-specific. Another host requires reviewed
  provenance and recalibration before measuring. The future full v2 controller
  has offline orchestration checks; the historical E1/E2 plus guarded E3 campaign
  is the source of the published results.
- No proven fsync bottleneck or causal explanation of rejection differences:
  queue occupancy/commit timing were not instrumented comparably in these trials.
- No reliable development-time log exists. Source lines and dependency counts
  describe maintenance surface, not productivity. The project uses Apache-2.0; dependency licenses are recorded separately.
  Dependency audit results are point-in-time, not clearance.

The Rust audit reports zero vulnerabilities at its recorded database revision but
one unmaintained chrono warning. No advisory was suppressed; maintenance triage
is in dependencies.md. A scan cannot prove absence of vulnerabilities.
