# Additional correctness verification

The unchanged external contract suite remains the acceptance gate for both
services. The additional tools below test the gate itself, broaden input
sequences, and audit recorded observations. They run in `make verify` and CI.
They do not change either service or produce benchmark evidence.

## Contract-gate self-tests

`make test-gates` copies compiled TypeScript into unique synthetic directories
under `work/verification`. It first runs an unmodified control, then introduces
six separate defects. Each must fail its intended assertion in the unchanged
external contract tests:

| Synthetic defect | Existing assertion |
|---|---|
| Wrong stable error message | C14.0 malformed request |
| UTF-16 length instead of UTF-8 bytes | C04.33 message boundary |
| Duplicate decoded JSON key accepted | C14 parser cases |
| Commit partial batch on duplicate | C09 rollback |
| Reverse the equal-timestamp ID order | C11 ordering |
| Return acceptance without inserting rows | C01 persistence |

Build errors, startup failures and timeouts do not count as successful detection.
The report retains mutation hashes and TAP log hashes. These are six targeted
TypeScript mutants, not a proof against every possible defect. The last mutant
checks missing persistence; the existing deterministic failure suite separately
tests the commit/acknowledgement barrier, crashes, queues and concurrency.

## Seeded differential sequences

`make test-differential` runs production TypeScript A source/JavaScript and
maintenance Rust M2 on separate temporary databases. The default corpus uses
seeds `1,7,42`, two rounds each: 193 explicit HTTP requests and 14 persistence
checkpoints per target. Readiness probes are additional harness traffic, not
counted corpus cases. Each checkpoint stops the service, independently inspects
SQLite, and restarts when another step follows. The final checkpoint expects
119 exact rows.

The corpus has 18 required families: health, valid writes, UTF-8 boundary,
byte/batch/body limits, duplicate IDs, atomic rollback, duplicate JSON keys,
invalid UTF-8/Unicode, timestamps, shapes, valid/invalid queries, media types,
routing and persistence/restart. Removing a family or the final checkpoint fails
validation. Generated variation is bounded, not exhaustive or coverage-guided
fuzzing. It does not replace the concurrency/failure tests.

Expected responses and state come from the contract and an independently written
model, not either service. A shared backend bug therefore cannot pass merely
because both return the same wrong output. HTTP status, exact error messages,
JSON values, array ordering and contract headers are checked. JSON object key
order and the permitted JSON content-type spelling are normalized; no numeric
tolerance, wildcard fields or error-class-only comparisons are used.

Raw request bytes are saved as base64, preserving duplicate keys and invalid
UTF-8. Reports retain seeds, corpus hash, source/build hashes, runtime/storage
metadata, every expected/actual observation and execution errors. Mismatches
are grouped by structural field and kind; the full observations remain. Grouping
does not shrink a counterexample or turn failures into passes.

```sh
make test-verification          # 14 checks of the new tools themselves
make test-gates                 # unmodified control + six rejected mutants
VERIFICATION_ID=my-seeds VERIFICATION_SEEDS=123,98765 VERIFICATION_ROUNDS=3 make test-differential
VERIFICATION_ID=my-replay VERIFICATION_REPLAY=work/verification/my-seeds/report.json make test-differential
make audit-verification REPORT=work/verification/my-replay/report.json
```

IDs must be unique; a previous output directory is never overwritten. Replay
checks the recorded corpus hash before execution and uses those exact request
bytes and expectations. The offline auditor checks every saved observation
against the corpus, not just a green summary. Missing cases, changed oracles,
changed ledgers, partial results and errors cannot pass. Hashes detect drift;
they are not signatures or protection against coordinated forgery of all files.

To include original frozen Rust B on the verified Mac, first prepare/build the
[isolated comparison checkout](frozen-benchmark.md), then run:

```sh
FROZEN_COMPARISON=work/frozen-comparison-v1 VERIFICATION_ID=my-three-way make test-differential
```

This optional target requires the fixed comparison revision, clean source and
all original B source/build hashes. Linux CI runs A/M2 correctness only. A's
source, compiled JavaScript and lockfile match the tag; the host Node/SQLite
binary hashes are recorded separately because the tagged native addon is
Mac-specific. Benchmark guards remain unchanged and still require their original
reviewed native build evidence. No current result is relabeled as a benchmark.

## Related-repository review and scope

The static review of `erkamyaman/rust-anything` was pinned to commit
`f5cf6b30ce1116e09ee598b074ed00831aceecdc` (manifest 5.1.1). Useful concepts were
[testing deliberate semantic defects](https://github.com/erkamyaman/rust-anything/blob/f5cf6b30ce1116e09ee598b074ed00831aceecdc/src/selftest.rs),
[seeded input variation](https://github.com/erkamyaman/rust-anything/blob/f5cf6b30ce1116e09ee598b074ed00831aceecdc/src/fuzz.rs),
[structured mismatch grouping](https://github.com/erkamyaman/rust-anything/blob/f5cf6b30ce1116e09ee598b074ed00831aceecdc/src/mismatch.rs)
and [explicit coverage gaps](https://github.com/erkamyaman/rust-anything/blob/f5cf6b30ce1116e09ee598b074ed00831aceecdc/src/obligations/gaps.rs).
The RustBucket implementation is independently written; no upstream source or
dependency was imported, and no third-party executable/setup was run. Upstream
is MIT-licensed; future substantial code copying must retain its required notice.

No production module identified in this review was a useful replacement for our
bounded SQLite service. A general migration framework, fallback router, AST
analysis engine and relaxed comparison rules would add scope without addressing
a current requirement. Upstream performance claims were not reproduced and do
not support RustBucket claims. The remaining original-plan experiment still
requires a dedicated prepared Linux host.
