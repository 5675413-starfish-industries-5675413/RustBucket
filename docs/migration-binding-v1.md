# Generate a typed Node binding

Choose a small synchronous function with value semantics, no external side
effects and a known TypeScript implementation. Supply a declaration and a
reviewed Rust function. RustBucket generates the model, Neon conversions,
typed ESM wrapper and a locked build. The developer still writes the algorithm
and decides whether its cost and behavior justify adoption.

## Try it

In a RustBucket checkout with the locked dependencies, run the example once
per fresh directory. Use Node 26.13.1, Rust 1.100.0 with rustfmt and Clippy,
a native linker and access to the locked crates or a populated Cargo cache.

```sh
make migration-binding-example MIGRATION_BINDING=work/binding-01
cat work/binding-01/evidence.json
```

From a consumer with the local 0.14.0 tarball installed, run the following
commands at the project root. Use a new destination for every revision.

```sh
bin=./node_modules/.bin/rustbucket-bind
sample=node_modules/@rustbucket/migration/examples/migration/binding
"$bin" describe "$sample/contract.ts"
"$bin" generate "$sample/contract.ts" "$sample/component.rs" generated
"$bin" check "$sample/contract.ts" "$sample/component.rs" generated
node generated/build.mjs
# Node can strip types in the consumer, outside node_modules.
cp "$sample/original.ts" generated/original.mts
node --input-type=module <<'JS'
import { createBinding } from "./generated/index.mjs"
import { summarize } from "./generated/original.mts"
const api = createBinding(summarize)
const input = { readings: [{label: "a", value: 4, active: true}], minValue: 2 }
const expected = { selected: [{label: "a", value: 4, active: true}], total: 4 }
console.log(api.status())
console.log(api.enable([{input, expected}]))
if (api.status().owner !== "rust") throw Error("binding did not qualify")
console.log(api.call(input))
console.log(api.disable())
JS
```

To install on a matching host without Rust, follow the
[prebuilt package guide](migration-native-v1.md).

## Define your boundary

1. Copy the declaration pattern from `contract.ts`. Export plain interfaces
   and one `export declare function summarize(input: Request): Summary`.
   Run `describe` to preview the Rust model and TypeScript declarations.
   The parser reads the contract without importing the project. Run the
   project's own type checker with strict and exact optional property checks.
2. Supply one UTF-8 Rust module implementing
   `pub fn run(input: crate::model::InputValue) -> Result<crate::model::OutputValue, String>`.
   The preview shows the actual record types. Rust fields use snake case and
   raw identifiers such as `r#type`. JavaScript keys retain their spelling.
3. Generate, review and check the output. The check regenerates the expected
   file contents in memory and compares their hashes. Extra files are ignored.
   Build explicitly with the generated script. No installation hooks run.
4. Import `createBinding` from `./generated/index.mjs`. Keep the original
   implementation available. Pass independent, synthetic fixtures derived
   from existing tests to `enable`. Inspect the returned status before routing
   work. Run the unchanged app tests under both owners and test rollback.
   The short example above only checks wiring.

| TypeScript | Rust | Boundary rule |
| --- | --- | --- |
| string | String | Well-formed Unicode, including NUL |
| number | f64 | Finite binary64, including negative zero |
| boolean | bool | No coercion |
| T[] or Array&lt;T&gt; | Vec&lt;T&gt; | Dense arrays, ordered elements |
| T &#124; null | Option&lt;T&gt; | Explicit null is None |
| field?: T | Optional&lt;T&gt; | Absent is Missing, explicit undefined is rejected |
| Named interface | Struct | Own enumerable data fields, no extra keys |

Optional and nullable compose. A missing nullable field is `Missing`, while
an explicit null is `Present(None)`. The wrapper accepts plain value trees
only. It rejects getters, proxies, shared object references, malformed
strings, custom prototypes, sparse arrays and cycles. Object identity,
mutation, property order and descriptor flags are outside the contract.
Imports, index signatures, tuples, arbitrary unions, promises, callbacks,
generics, classes and recursive records are unsupported.

The generator allows 64 KiB of declarations and 1 MiB of Rust source,
up to 32 reachable interfaces with 1–64 fields each, a type depth of 16
and 1,024 expanded type nodes across both roots. Syntax nesting and names
are also restricted. Each value tree allows 65,537 nodes including the root
and 1 MiB total UTF-8 string values. These checks bound conversion, while
the code inside the supplied function controls its own memory and runtime.

## Ownership and trust

TypeScript owns calls initially. Enabling first disables any previous native
owner. It checks the source manifest, local build receipt, OS, CPU, addon
digest and embedded identity. Both implementations must match the expected
outputs for all 1–10,000 supplied cases on independent clones. Missing or
changed artifacts and failed comparisons leave TypeScript active. Inspect
`status().reason` for the outcome. There is no background comparison.

Invalid input fails before dispatch. A caught native exception or invalid
output disables the addon for subsequent calls and propagates the error
without replay. `disable()` explicitly restores TypeScript. A validly shaped
but incorrect production result can escape a finite fixture suite. Never
use this mode for writes, long blocking work or untrusted code.

Builds and native addons run with host privileges. Hashes help detect local
drift. They do not authenticate code or isolate crashes. Use trusted source,
build tools and directories, keep each build immutable, and use the public
wrapper. Calling the addon directly bypasses validation. Qualification is
specific to the host, compiler, contract and fixtures tested. Cross-platform
binary distribution, speed and application-wide equivalence require further
evidence.
