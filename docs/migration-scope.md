# Scope-aware assessment and discovery

The [discovery command](migration-assessment-v1.md#discover-a-project-before-assessment)
produces a reviewable inventory. Assessment uses only the inputs selected
by the developer. Neither command follows package scripts or executes source.
On the pinned JSON Server source archive discovery found 16 TypeScript
files including the six tests, one manifest and one lockfile. The bin hint
`lib/bin.js` mapped to `src/bin.ts`. A built tree can contain both. In that
case the tool presents both candidates for review.

## Why scope matters

```js
function local() {
  const fetch = x => x;
  const require = x => x;
  return [fetch("local"), require("./local-only.js")];
}
function remote(url) { return fetch(url); }
```

The 0.1.0 analyzer raised a missing module and two runtime calls along with
the mandatory coverage warning. In 0.2.0 only the global call on line 6 and
coverage remain. The source is never evaluated. The two functions declared inside local have no effect on remote. A type-only import provides no runtime implementation.

## Engineering decision

Reuse the existing Prettier TypeScript parser. Run the pinned TypeScript
ESLint scope manager against the same AST and identify reads by node
identity. The adapter distinguishes erased declarations, direct aliases
and a small set of known Node bindings. The four new npm packages use
the distribution lockfile only. The checkout's `make build-harness` installs
that isolated tree with lifecycle scripts disabled. This preserves the
root package lock required by the frozen service verifier. Run that Make
target first if invoking raw compiler commands from a clean source tree. The existing analyzer,
parser and support hashes are joined by the scope adapter hash, scope
manager version and hashes of selected implementation modules.

Use Oxc as an independent development check. This exercises an independent
Rust parser and semantic engine without requiring a native addon for normal
source discovery. The small [Rust program](../qualification/scope/src/main.rs)
uses the locked Oxc 0.165.1 crates. It reports both resolved and unresolved
references at UTF-8 byte offsets. The [driver](../qualification/scope/check.mjs)
matches marked references in 16 JS, TS and TSX files against independently
specified local/global expectations, converting JS offsets to bytes. Both
implementations must agree with each of the 30 expectations. The corpus
covers nested scopes, function and var hoisting, catch clauses, destructuring,
type-only imports, block scopes, Unicode, loop variables and parameter defaults.
Early comparisons exposed a type-only import and a for-of binding that the
adapter needed to handle explicitly.

```sh
make test-migration-scope
make test-migration
```

The first command builds an isolated Rust crate with its own lockfile, runs
formatting and Clippy checks and executes the differential corpus. The second
tests the user-facing workflow, including unresolved imports, altered evidence
and unsafe inputs. Oxc is absent from the consumer tarball. Integration tests
also exercise discovery, assessment and audit through a fresh local installation.

## Limits and upgrades

Treat unresolved names as possible host references. This file-level analysis
cannot prove that a callback is pure or identify every runtime-loaded module.
Injected parameters, computed property access, reassignments, arbitrary factory
calls and transitive aliases require review. A binding's origin and the effect
of invoking it are separate questions. The mandatory coverage decision remains.

Use the original installation to audit an older handoff. The versioned
configuration shape remains v1, but changed analysis code alters the engine
fingerprint. For a new migration re-run assessment and review the regenerated
decisions. Discovery alone cannot enable a candidate.
