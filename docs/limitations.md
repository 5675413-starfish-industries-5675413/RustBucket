# Current limitations

- Both implementations and TS→Rust→TS interoperability are locally verified.
  Final A/B campaign, charts and migration recommendation are not complete.
- Verification is on macOS ARM64, not Linux x86_64. Process-kill tests do not prove
  hardware power-failure durability. Filesystem and hardware guarantees apply.
- CLI, Python and service SQLite bindings can differ. Native service metadata is
  in docs/evidence/typescript-runtime.json; do not substitute CLI version.
- The deterministic suite covers count/byte/read/global rejection and permit
  recovery, but no sustained process-RSS overload time series exists yet.
- No auth, TLS, retention, pagination or query-by-ID. Bind is restricted to
  loopback. Ambiguous delivery needs bounded-filter or operator DB reconciliation.
- CI and cross-host reproduction are not yet verified. npm audit is a point-in-
  time dependency scan, not proof of absence of vulnerabilities.
- Tests use process groups on POSIX. Windows teardown has not been verified.

- Rust uses SQLite 3.54.1 like TypeScript, with different native compile options
  documented in evidence. cargo-audit is not installed; no Rust vulnerability
  audit is claimed. A locked 65-package dependency inventory is recorded.
