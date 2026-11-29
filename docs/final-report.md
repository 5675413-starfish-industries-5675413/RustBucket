# Final technical report

Can an equivalent Rust replacement reduce the resources needed by this bounded,
SQLite-backed log API while preserving behavior? On the measured Mac, Rust used
substantially less process RSS at equal load. Successful latency mostly matched;
capacity ranking remains inconclusive. Rust rejected more requests at the median
under the shared overload schedule. The evidence supports a **conditional memory
case**, not a blanket migration recommendation or pure-language speed claim.

Retain the TypeScript implementation by default unless process memory is an
actual deployment constraint and the extra implementation/build maintenance is
justified. If it is, evaluate Rust on the intended deployment host and workload
with explicit acceptance criteria before switching. No business cost threshold
was declared, so these measurements alone cannot establish economic value.

## What changed and what stayed fixed

A uses Node/Fastify, strict duplicate-aware decoding and better-sqlite3 in two
Worker threads. B uses Axum/current-thread Tokio, an iterative JSON decoder and
rusqlite in two dedicated blocking threads. Both retain the same three routes,
strict field/date/UTF-8 rules, stable errors, atomic single-POST transactions,
commit-before-201 boundary, schema/indexes and query ordering. Both use one writer
and one reader, SQLite WAL/FULL, identical cache/timeout/checkpoint/page settings,
global 256-request admission, 64 writes/8 MiB raw write bytes, 32 reads and a
10-second graceful-shutdown budget. No optimized C variant was run.

A: `041d5eaed0c1330e7dcde175afb576dc90ef49f0`, tag `baseline/typescript-v1`.
B: `8d3aa36d30137a3dde5ec7de3c352c96a36438ed`, tag `baseline/rust-equivalent-v1`.
The measured service code and shared contract remain unchanged. E1/E2 recorder
checkpoint was `ea34d09`; guarded E3 was `95eb702`. Postcollection reporting and
future reproduction changes do not change that provenance.

## Environment and correctness

Apple M4 Pro, 14 logical cores, 48 GiB RAM, macOS 26.6.2 ARM64, host digest prefix
`690fad0c`. Node 26.13.1/npm 11.20.0; Rust/Cargo 1.100.0; k6 2.4.0;
Python 3.15.2/psutil 7.2.2/matplotlib 3.11.2. Production compiled TS and Rust
release without fault hooks. Both service SQLite libraries report 3.54.1, with
disclosed native compile-option differences. Exact compiler metadata, binary
hashes, power readings and commands are retained in per-run manifests.

Seed 12345, deterministic paired IDs/payloads, independent starting DB per run,
100,000 seed rows for read/mixed profiles, 5 s idle/30 s warmup/120 s offered
measurement/30 s cooldown. E3 v2 adds 1 s of zero-arrival executor headroom.
E1 ran on UTC November 18, 20 and 26; E2 on November 26; guarded E3 on November
27–28, 2026. Five independent alternating A/B pairs per E1 profile and E3; all
between-run gaps remain visible. The capacity search is a separate experiment.

The unchanged shared suite has 117 checks per implementation, including strict
validation, atomic duplicate rollback, count/byte/global/read admission, writer
and reader death, deterministic barriers around transaction/commit, SIGKILL,
shutdown and restart. Nine native checks per side, two interoperability/isolation
checks, seven harness checks and four schema checks bring core checks to 265;
21 measurement-tool checks make the full preflight 286. Postcollection
report/controller checks are separate. See [final verification](progress.md) for
fresh runs, including the preserved host-sleep interruption rather than a hidden
retry. The clean-source demo independently verified TS → Rust → TS persistence.

There were 74 measured attempts: 72 valid and two invalid retained, plus one
launch failure before measurement. Valid-run DB audits independently matched
18,413,260 acknowledged events. Invalid-run inspections matched another
1,453,740 without promoting either run to valid. Counts span separate databases,
not globally unique IDs. Process-crash tests do not prove physical power-loss
behavior; a committed batch can survive without an observed response.

## Equal-load results (E1)

Each cell is **median [minimum–maximum]** across five independent per-trial
values, shown **TypeScript A / Rust B**. RSS is whole-process MiB, including
workers. Every E1 run had zero non-success HTTP outcomes and zero generator drops.
Different rows use different offered rates; compare A/B within a row.

| Profile | Offered requests/s | Steady RSS MiB A / B | Committed events/s A / B | Service CPU cores A / B |
|---|---:|---|---|---|
| write-small | 20 | 106.359 [105.75–106.594] / 9.234 [9.094–9.344] | 20 [20–20] / 20 [20–20] | 0.024 [0.022–0.029] / 0.02 [0.02–0.022] |
| write-batched | 10 | 110.586 [109.266–113.719] / 15.625 [15.156–15.734] | 500 [500–500] / 500 [500–500] | 0.064 [0.062–0.065] / 0.055 [0.053–0.064] |
| read-filtered | 50 | 120.703 [118.141–122.359] / 10.141 [10.047–10.234] | 0 [0–0] / 0 [0–0] | 0.094 [0.093–0.098] / 0.086 [0.085–0.089] |
| mixed-80w-20r | 250 | 131.359 [131–134.484] / 13.188 [12.953–13.797] | 2000.083 [2000.083–2000.083] / 2000.083 [2000.083–2000.083] | 0.228 [0.224–0.235] / 0.227 [0.225–0.232] |
| mixed-20w-80r | 20 | 115.375 [113.445–115.453] / 13.344 [13.172–13.406] | 40.333 [40.333–40.333] / 40.333 [40.333–40.333] | 0.053 [0.051–0.057] / 0.045 [0.043–0.048] |

Median steady RSS reductions were 85.87–91.60%, or 94.961–118.172 MiB across
profiles. Percent delta is `100*(B-A)/A`, negative for less RSS. Memory savings
are not throughput improvements: completed work matched the offered E1 schedule.
Read-only workloads commit no events; GET throughput is reported separately in
the per-trial CSVs. CPU cores are process user+system CPU time per sampled wall
span; fractions below one do not prove storage is the bottleneck.

![Independent idle, steady and sampled peak RSS](figures/equal-load-memory.png)

Successful POST latency in milliseconds:

| Profile | p50 A / B | p95 A / B | p99 A / B |
|---|---|---|---|
| write-small | 1 [1–2] / 1 [1–2] | 2 [2–3] / 2 [2–2] | 3 [3–3] / 3 [3–3] |
| write-batched | 5 [5–6] / 5 [4–5] | 29 [29–33] / 29 [28–36] | 32 [32–36] / 32 [31–39] |
| read-filtered | not exercised / not exercised | not exercised / not exercised | not exercised / not exercised |
| mixed-80w-20r | 1 [1–1] / 1 [1–1] | 17 [17–18] / 17 [17–18] | 20 [20–25] / 20 [19–21] |
| mixed-20w-80r | 3 [3–4] / 3 [3–3] | 27 [22.55–28] / 28.85 [24.1–29.55] | 30.17 [30–32] / 31 [29–33] |

Successful GET latency in milliseconds:

| Profile | p50 A / B | p95 A / B | p99 A / B |
|---|---|---|---|
| write-small | not exercised / not exercised | not exercised / not exercised | not exercised / not exercised |
| write-batched | not exercised / not exercised | not exercised / not exercised | not exercised / not exercised |
| read-filtered | 2 [2–2] / 2 [2–2] | 3 [3–3] / 3 [3–3] | 3 [3–4] / 3 [3–3] |
| mixed-80w-20r | 1 [1–1] / 1 [0–1] | 1 [1–1] / 1 [1–1] | 1 [1–2] / 1 [1–2] |
| mixed-20w-80r | 3 [3–3] / 3 [2–3] | 4 [3–4] / 4 [3–4] | 4 [4–4] / 4 [4–4] |

The client clock has 1 ms resolution. A recorded zero is below that resolution,
not instantaneous work. Mixed-read POST p95 median was A 27 / B 28.85 ms; there
is no uniform Rust latency advantage. The figures retain independent observations
instead of manufacturing confidence intervals from correlated requests.

![Successful POST and GET latency at equal load](figures/equal-load-latency.png)

Per-profile figures also show CPU, throughput and errors:
[small writes](figures/equal-load-write-small.png), [batched writes](figures/equal-load-write-batched.png),
[reads](figures/equal-load-read-filtered.png), [write-heavy](figures/equal-load-mixed-80w-20r.png),
[read-heavy](figures/equal-load-mixed-20w-80r.png). Full numerical deltas and ranges are in
[equal-load-comparison.json](evidence/equal-load-comparison.json).

## Capacity (E2)

Frozen SLO: HTTP success ≥99%, successful POST p95 <500 ms and GET p95 <250 ms,
no unexpected 5xx/statuses, exact persistence, and sampled service RSS ≤512 MiB;
validity separately requires zero generator drops and sampling/CPU gates.
The fixed rates were 500/750/1,000/1,250 requests/s, batch 10, 80% writes. Search
stopped per variant on its first invalid trial or SLO failure, then required four
fresh confirmations of the highest passing tested rate; no fallback selection.

| Variant | Confirmed tested rate | Passing trials including initial | Search stop |
|---|---:|---:|---|
| A TypeScript | 750 requests/s | 5 | Valid 1,000 trial: 98.0025% success, 2,397 POST 429 / 120,000 requests |
| B Rust | 500 requests/s | 5 | Invalid 750 trial: 65 generator drops; not a capacity ceiling |

There is **no relative capacity ranking or exact ceiling**. B's invalid run
retains 1,257 POST and two GET 429 observations, but its incomplete offered
schedule cannot be treated as a valid service-capacity result. Thirteen attempts
include twelve valid and one invalid. Successful-only latency is not the SLO.

![Capacity outcomes with invalid observations marked](figures/capacity.png)

## Overload and recovery (E3)

Ten guarded v2 runs each completed the intended 71,000 requests with zero drops.
All observed 429 and recovered in the first 5-second tail bin, sustaining limits
through the tail end. A reported recovery offset of zero means within that first
bin, not zero-time recovery. No 5xx, network errors or timeouts were observed.

| Metric | TypeScript A median [range] | Rust B median [range] |
|---|---|---|
| Sampled peak RSS MiB | 207.031 [206.828–209.219] | 23.344 [22.156–26.234] |
| Non-success requests, all 429 | 3.473% [2.885–9.220] | 7.146% [3.610–10.654] |
| Maximum rolling 5 s generator CPU cores | 0.557 [0.555–0.561] | 0.544 [0.537–0.558] |

Rust's lower RSS came with **higher median rejected work** in this overload
experiment; ranges overlap widely. We have no causal trace proving why. E3
independent DB checks matched 5,297,890 acknowledgments, including warmup.

![Overload and recovery outcomes alongside RSS](figures/recovery-timeline.png)

## Failures, confounders and interpretation

The original E1 controller interruption has no established cause. The original
E3 v1 run sent 70,999/71,000 requests and remains invalid; no count gate was
relaxed. Pinned k6 source and no-HTTP probes supported an executor-boundary race.
A separately versioned one-second zero-arrival guard preserved the offered
schedule. Its first launch failed CLI registration before measurement; a reviewed
fix preceded all ten valid v2 trials. AC loss stopped v2 before pair five;
continuation independently audited eight runs and executed only the missing pair
after power returned and a fresh preflight. See [Phase 5 results](phase5-results.md).

Thermals, competing load, charging state and caches were uncontrolled; AC checks
were at boundaries. Native SQLite compile flags differ. Sampled peaks can miss
transients. Five trials and wide ranges do not warrant a significance claim.
SQLite's single writer and synchronous commits are plausible bottlenecks, but
CPU/latency alone do not establish fsync causality. Comparable internal queue,
commit-time and lock-wait instrumentation was not collected. The result is a
whole-stack comparison on one host, with censored capacity evidence.

## Cost, maintenance and decision

Physical production-source counts, including comments/blanks: TypeScript 786
lines in 11 files; Rust 1,496 in 10 files. The locked inventory has 86 npm entries
including development/optional packages and 65 Cargo packages including build
and target dependencies. These are not equivalent measures of runtime footprint
or productivity. No reliable elapsed engineering-time accounting exists.

TypeScript requires Node and a native SQLite module plus compiled workers;
Rust requires a release toolchain build and bundled SQLite compilation, producing
one service executable. Rust introduces ownership, permit-transfer and shutdown
coordination complexity; TypeScript needs explicit message correlation and
worker-failure cleanup. Both still rely on the same external contract and storage
semantics. The tested sequential DB handoff avoids a data-format migration, but
deployment rollback and target-platform qualification remain operational work.

**Decision: conditional memory-driven migration case.** Keep TypeScript unless
that memory reduction solves a concrete constraint and target-host testing accepts
Rust's overload behavior and maintenance cost. Do not migrate on a claimed
capacity or latency win from this dataset. A controlled Linux host, different
storage/fsync cost, database size or read/write mix could change the decision.
Phase 6 optimization C was deliberately skipped; no B/C claims exist.

## Reproduction and delivery limits

Follow [reproduction.md](reproduction.md) for a small smoke, the guarded future
full campaign and regeneration from the immutable raw archives. The future full
v2 controller is tested offline; it is not a new measured campaign. The completed
historical campaign and all invalid attempts remain the report's evidence.

The [claims matrix](claims-to-evidence.md) links important assertions to tests,
source tags and measurements. [Dependency review](dependencies.md) records the
actual npm and cargo audits, including the unmaintained chrono warning.
[GitHub delivery](github-delivery.md) records remote Linux correctness CI.
No controlled Linux performance measurement is claimed.
See [progress](progress.md) for final verification and any unfinished delivery gate.
