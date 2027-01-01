# Should this filter move to Rust?

G6.1 and G6.2 are checkout-only experiments on [the pinned JSON Server
application](migration-qualification-v1.md). The npm package, G5 addon and
original log-ingestion experiment remain unchanged. The developer chooses
whether to migrate. This screen never changes routing.

## Local result on December 28, 2026

On the Apple M4 Pro, both changes improved the original filter in this
experiment. For nonempty queries, preparing the predicate in TypeScript
was consistently faster than evaluating the plan in native batches.
**Keep TypeScript for this workload.** Neither experimental implementation
is enabled in the distributed toolkit.

| Filter on 10,000 rows | TS original | G5 Neon | TS planned | Rust batch | Batch / planned |
|---|---:|---:|---:|---:|---:|
| Empty | 0.103 | 1.415 | 0.007 | 0.012 | JS shortcut |
| Equality | 1.465 | 6.779 | 0.109 | 0.733 | 6.67× |
| Range | 1.515 | 9.407 | 0.126 | 0.890 | 7.02× |
| Text | 1.804 | 11.255 | 0.212 | 1.273 | 5.98× |
| Nested | 6.146 | 37.058 | 0.546 | 2.354 | 4.29× |

Times are medians in milliseconds per scan. Ratios use paired process
medians before aggregation. The [local gate](evidence/migration-performance-v1-gate.json)
records the variants, command set, sample counts, checks and artifact hashes.
The difference between G5 and the new Rust candidate combines batching, query
planning and a changed division of work between JS and Rust. This comparison
cannot isolate the contribution of each change.

## Reproduce

Use the pinned [G5 prerequisites](migration-qualification-v1.md) and a trusted
installation generated on this machine. Run from the repository root with the
locked npm dependencies installed. To create a new installation, run
`make migration-qualification MIGRATION_PACKAGE=work/qualification-01`.
Use the directory printed after **Fresh installation** for `CONSUMER`. This is
the live temporary consumer with its app, evidence and executable toolkit.
The package output directory only holds the archive and copied reports.
Keep the same Node path, Cargo cache, Rust installation and platform.
The commands run code from the consumer, including its recorded build commands.
Never point them at untrusted downloaded reports.

```sh
make test-migration-performance
make migration-profile migration-profile-audit MIGRATION_CONSUMER="$CONSUMER" MIGRATION_PROFILE=work/profile-01
make migration-compare migration-profile-audit MIGRATION_CONSUMER="$CONSUMER" MIGRATION_PROFILE=work/compare-01
```

Use a **new** output directory for each collection. The two-way profile is
optional when running the full four-way comparison. Recheck an existing result
with `make migration-profile-audit MIGRATION_PROFILE=work/compare-01`. That
offline command verifies the raw file digest, trial files, candidate summaries
and recalculated report. It cannot authenticate coordinated edits to all files.
To recheck live candidate gates, build the harness in the same checkout and
run `node dist/scripts/assess-migration.js audit work/compare-01/batch/checked`
and the same command for `planned/checked`. Failed attempts keep an
`invalid.json` and any completed trials. Keep these directories private.
Paths, profiles and temporary app copies can contain host information.

## What changes

| Variant | Work per scan |
|---|---|
| original | Pinned TypeScript predicate on every row |
| native | G5 reference, one Neon call per row |
| planned | Compile the query once into TypeScript predicates, then filter |
| batch | Prepare the same plan once in TypeScript. Rust decodes it per chunk of up to 4,096 rows and returns selected indices. JS reuses the original objects. |

Both new paths use a copy for empty queries, so this case measures the same
JS shortcut. Rust scopes temporary handles every 64 rows. Strict equality,
numeric comparisons, branching and traversal run in Rust. JS callbacks preserve
coercion, membership and text behavior. At 48 nested levels the original
predicate handles the remaining subtree. The scope is dense arrays of plain
JSON objects with no getters, proxies or concurrent modification.

Each candidate gets a copy of the checksum-verified upstream files and installed
dependencies. An exact module hook substitutes only the in-memory filter site
in the source and compiled Service. A changed site fails the run. The original
test files stay byte-identical. Direct matcher tests inside the upstream suite
still import the original predicate. Service tests exercise the hook. Separate
differential cases call the new filter directly. G5's original 60-call gate
still applies to G5. The two new variants count scans and batch calls instead.

Before timing, both variants must pass the original test identities and totals,
10,206 direct comparisons, 110 size and identity cases, and the G2/G3/G4
HTTP, restart, storage, missing-artifact fallback and rollback checks. The
TypeScript failure test temporarily removes its compiled plan. The Rust test
removes the addon. Both must restore the original owner and match the G5
persisted digest. All original files are rechecked.

## Measurement and decision

[The protocol](../qualification/performance/protocol.mjs) defines five queries,
10,000 deterministic records, an independent selection oracle and the screen.
Each of eight rounds uses fresh processes in balanced order. Every process
runs four warmups and ten timed scans per query in fixed order. A timed scan
includes plan creation, any conversions, selection and result construction.
Ordered ID checks and identity checks occur outside the timing window. Each
nonempty batch query must use exactly three native calls per scan.

- `raw.json` includes process order, host, input and code digests, individual
  observations and candidate gate summaries. The Git SHA identifies the base
  checkout. Consult the recorded file hashes for uncommitted code.
- `report.json` gives the median of eight process medians, paired ratios and
  their range. The p95 is nearest-rank over 80 scans per query and variant.
  Observations within a process are correlated.
- CPU microseconds sum process user and system deltas around each scan.
  RSS is the maximum whole-process resident size sampled after scans. The
  event-loop measurement times through the next scheduled immediate callback,
  including the synchronous scan. It is a blocking diagnostic, not HTTP latency.
- A candidate merits further investigation only if both the median paired
  elapsed-time ratio and pooled p95 favor it over each TS control on every
  nonempty query. This intentionally conservative filter-specific screen
  has no universal threshold. A successful run can recommend keeping TS.

These measurements omit concurrent requests, network, disk, cold start and
production data distributions. Fixed query order, runtime optimization, GC,
host power and thermals can affect results. Treat all Mac results as exploratory.
No CI timing supports a speed claim. [Progress](progress.md) records the
specific local results and outstanding work.
