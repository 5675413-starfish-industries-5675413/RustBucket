# Rust-Anything: migration-product review

Reviewed December 6–7, 2026, at
[`9dde0cb`](https://github.com/erkamyaman/rust-anything/tree/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1).
This is a static code/documentation review. No upstream executable, setup command,
agent integration or advertised performance experiment was run. The earlier
`f5cf6b3` review remains historical evidence; the recommendations here address
the user's broader product goal.

## What the architecture offers

| Capability | Inspected implementation | RustBucket decision |
|---|---|---|
| Choose migration boundaries | [`whole_app.rs`](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/src/whole_app.rs#L371-L470) combines detected entry points, package declarations, imports and dependency fit | Relevant for a future project assessment; static heuristics must not become guaranteed coverage or predicted speedup |
| Agent-driven implementation loop | [`go.rs`](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/src/go.rs#L381-L440) profiles and scaffolds; its later loop invokes an agent, checks for remaining stubs and gates results | Rust-Anything is not a TypeScript translator. Qualify its integration for G3 rather than pretending the new verifier writes Rust |
| In-process bindings | [`codegen_tswire.rs`](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/src/codegen_tswire.rs) generates binary wire support; [bridge documentation](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/docs/how-it-works.md#what-bridge-decides) describes unsupported shapes and JS value markers | Potential desktop/background-component path. Must qualify callbacks, object identity, UTF-16, special numbers, async behavior and Node ABI; not implemented in G1 |
| Whole-command and server behavior | [Whole-app documentation](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/docs/whole-apps.md) describes argv/stdin/stdout/stderr/file recording, HTTP replay and side-effect sinks/dumps | Adopt a command-oriented verification boundary first; then add HTTP and state adapters without a RustBucket-specific schema |
| Gradual replacement and fallback | [`front_door.rs`](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/src/front_door.rs#L898-L960) scaffolds an entry point; `check_unit_gate` rejects wiring when checks fail unless explicitly skipped | Relevant to adoption. Do not add it to the historical A/B experiment. Future gate must expose fallback and never silently skip validation |
| Remove the old implementation only after checks | [`lift.rs`](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/src/lift.rs#L1577-L1650) checks recording/front-door state and stages work; file/module also handles obligations, replay gaps and recovery | Future cutover should require coverage review, no unexplained fallback, independent state checks and rollback evidence |
| Resumable progress | [`port_map.rs`](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/src/port_map.rs) exposes ports, saved results and gates | A future migration map should distinguish planned, implemented, checked and adopted units |
| Bounded subprocess lifecycle | [`process.rs`](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/src/process.rs#L272-L332) uses owned process groups and bounded stream handling | G1 implements its own bounded local command runner with explicit failure evidence; this is not an OS sandbox |

## Concrete G1 adoption

The new independently written CLI accepts a project's original/replacement
commands and scenario contract. It captures exact exit status, stdout, stderr
and regular files after each process invocation. Sequential steps share a
scenario directory, making persistence across process restarts observable.
Both the original and replacement must satisfy developer-supplied expectations;
the replacement also must match the recorded original. Hashes and frozen
configuration reject stale baselines. Offline audit recomputes the verdict.

This goes beyond adding tests to the existing ingestion service: no ingestion
endpoint, event schema, health response, database name or service target selector
is required by the command interface. It is still only the first supported
adapter. See the [actual interface and limits](migration-toolkit-v1.md).

We do not adopt permissive comparison defaults, automatically learned wildcards,
or a claim that matching recorded outputs proves complete equivalence. G1 has
no tolerances. A supplied expectation can itself be wrong, and unlisted side
effects or untested inputs remain outside the evidence.

## Reuse and licensing

The pinned upstream [license](https://github.com/erkamyaman/rust-anything/blob/9dde0cbec5d146f7d902fc3a61b66f96f15b92a1/LICENSE-MIT)
is MIT. No upstream implementation was copied into RustBucket and no runtime
dependency was added. The source references are retained outside Git for review.
Any later incorporation of upstream code must retain its required notices and
record the pinned revision. Integration, source incorporation and a new native
implementation are different decisions; G1 makes only the last of those.

The next product gate is a generic HTTP/state adapter, followed by qualifying
Rust-Anything's assessment/bridge workflow on an actual third-party application.
The repository-authored text-statistics example is not evidence that a startup's
whole application, desktop UI or production cutover is supported.

## G3 adoption — December 13, 2026

G1 and G2 now provide the reusable command and HTTP/state boundaries. G3 adopts
the reviewed boundary-evidence, explicit-obligation and resumable-progress ideas
through focused native tooling. The pinned Prettier TypeScript parser supplies
syntax and locations; the tool records declared entry points/dependencies,
unresolved imports, dynamic loading, workers, host APIs and JSX findings. Every
finding requires an explicit decision. It does not infer complete coverage or
predict speedup from those observations.

The generated handoff preserves original source/tests and the G1/G2 contract.
Original and replacement build/test reports are separate; resume derives progress
from fresh audited evidence and the selected baseline, rather than a manually
advanced task flag. A checked port remains distinct from production adoption.
The real command and HTTP clients exercise this integration; see
[the interface and limitations](migration-assessment-v1.md).

This qualifies the focused-native option in the G3 product gate. It does **not**
qualify or run Rust-Anything's executable, agent setup, binding generator or front
door. No upstream code was copied and no dependency was added. Upstream integration
remains a separate decision for adoption/bindings and third-party qualification.

## G4 adoption — December 14, 2026

The reviewed front door and staged replacement informed the
[local HTTP bridge](migration-adoption-v1.md). Each component starts on the
original, rechecks the full G3 evidence before opt-in and keeps the original
available for rollback. A single process owns the state during traffic.
Startup failure can fall back only after cleanup and independent inspection.
There is no shadow dispatch or automatic replay after an ambiguous response.
This is a native implementation using G2 and G3. The upstream executable was
not run and no upstream code was copied.
