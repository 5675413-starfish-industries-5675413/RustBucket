# Claims-to-evidence audit

Scope: frozen A `041d5ea`, frozen B `8d3aa36`; exploratory Mac measurements only.
Fresh local verification is summarized in progress.md and evidence/phase7-gate.json.
Historical raw trials retain their original source/tool hashes.

| Claim | Evidence | Limit |
|---|---|---|
| Same three-endpoint behavior | spec/behavior.md, spec/hashes.json; 117 unchanged tests per target in tests/contract | Tested contract, not all imaginable traffic |
| Atomic batches and commit before acknowledgement | duplicate/rollback tests; handshaked transaction/commit barriers in tests/contract/failure.test.ts | Crash after commit can persist without observed 201 |
| Count/byte/read/global admission bounded | service admission modules; deterministic queue/permit failure tests | No fixed process-RSS guarantee |
| Blocking SQL kept off HTTP path | dedicated TS workers and Rust storage threads; architecture.md | Whole runtimes differ |
| Persistence and database interoperability | tests/interop, scripts/inspect-db.py, make demo | Process failures, not physical power-cut proof |
| Production fault hooks isolated | P01 and I02; separate test entrypoint/feature build | Use production binaries for measurement |
| Lower median RSS at equal load | 25 matched E1 pairs; evidence/equal-load-comparison.json; figures/equal-load-memory.png | One Mac, native flags differ, sampled memory |
| Mostly matching successful latency | raw request ledgers, E1 p50/p95/p99 per-trial statistics | 1 ms timing; mixed-read POST p95 slightly worse for B |
| No established capacity ranking | capacity search/confirmation, invalid B750 with 65 drops; figures/capacity.png | Confirmed tested rates are not exact ceilings |
| Recovery under tested overload | ten guarded v2 runs, figures/recovery-timeline.png | First 5-second bin, not instantaneous; B median rejection higher |
| Every recorded 201 checked in valid trials | three independent audits in phase5-complete-summary.json, 18,413,260 exact matches | Across separate DBs; ambiguous outcomes remain distinct |
| Reproducible local build/API/smoke | clean source export, fresh locked installs/builds, demo, smoke and report checks | Local smoke/report reproduction on Mac; separate Linux CI run in github-delivery.md |
| CI configuration exists | .github/workflows/ci.yml, pinned official action SHAs, local equivalent checks | Remote run/status in github-delivery.md; no CI performance claim |
| Dependency review | evidence/dependency-inventory.json and dependency-audit.json | npm/cargo zero reported vulnerabilities at review; chrono unmaintained warning retained |
| Apache-2.0 project license | explicit user selection; official root LICENSE | Third-party terms remain separate |

Unsupported claims deliberately excluded: pure-language speedup, a sustainable
capacity winner, universal latency improvement, exactly-once delivery, proven
power-failure durability, vulnerability-free software, independent human security
review, controlled Linux performance, or a remote CI pass without the associated run evidence.

Final report tables are derived from reviewed JSON, including unfavorable
outcomes and full trial ranges. Benchmark archives retain invalid runs and launch
failures. Source tags, hashes, environment differences and interruptions are
reported rather than rewritten to simplify the story.
