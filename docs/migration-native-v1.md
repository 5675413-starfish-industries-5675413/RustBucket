# Install a prebuilt Node binding

Use this when a trusted build machine has Rust and the consuming application
only has Node and npm. The developer supplies the original TypeScript function,
its contract, a Rust implementation and independent examples. Build a separate
pair for each runtime. There are two private npm packages.

- The **wrapper** contains the ESM interface, TypeScript declarations, schema
  and validation code. Installing it alone keeps TypeScript available.
- The **companion** contains one platform-specific addon and npm metadata.
  The application installs it explicitly alongside the wrapper. There are no
  lifecycle scripts, registry dependencies, downloads or builds in either package.

The toolkit itself ships source templates. It includes no precompiled addon.

## Build and verify

Use toolkit 0.14.0 and the [binding prerequisites](migration-binding-v1.md).
Regenerate from the same reviewed contract and component when upgrading from
0.3.0. Run this in a project with the toolkit installed. Use fresh directories.
The example uses the included readings component.

```sh
set -e
bin=./node_modules/.bin/rustbucket-bind
sample=node_modules/@rustbucket/migration/examples/migration/binding
"$bin" generate "$sample/contract.ts" "$sample/component.rs" generated
node generated/build.mjs
"$bin" pack "$sample/contract.ts" "$sample/component.rs" generated release > packed.json
pin=$(node -p 'require("./packed.json").releaseSha256')
"$bin" verify release "$pin"
```

The pack command rechecks generated files against both inputs, validates the
build receipt and digest, then loads the trusted addon in a child process to
check its exported identity. It writes two tarballs, staging directories and
`release.json`. Only the two tarballs and receipt are needed for transfer.
Keep the SHA-256 pin from the builder in a trusted channel separate from those
files. The verify command checks that pin, the local runtime and both archive
digests. It runs no code from the archives. It does not establish authorship
or prove the Rust implementation correct.

## Use the packages

On the consumer, verify with the trusted toolkit using
`rustbucket-bind verify release "$pin"` before installation. Keep the verified
files immutable. This example continues the build walkthrough and installs
into a separate directory. It requires Node 26.13.1 and npm 11.20.0.

```sh
set -e
wrapper=$(node -p 'require("./release/release.json").wrapper.filename')
companion=$(node -p 'require("./release/release.json").companion.filename')
name=$(node -p 'require("./release/release.json").wrapper.name')
mkdir consumer
cp node_modules/@rustbucket/migration/examples/migration/binding/original.ts consumer/original.mts
cd consumer
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --offline --ignore-scripts --no-audit --no-fund "../release/$wrapper" "../release/$companion"
node --input-type=module - "$name" <<'JS'
import assert from "node:assert/strict"
import { summarize } from "./original.mts"
const { createBinding } = await import(process.argv[2])
const api = createBinding(summarize)
const input = {readings:[{active:true,label:"a",value:2}], minValue:1}
const expected = {selected:[{active:true,label:"a",value:2}], total:2}
assert.equal(api.status().owner, "typescript")
const status = api.enable([{input,expected}])
console.log(status)
assert.equal(status.owner, "rust")
assert.deepEqual(api.call(input), expected)
assert.equal(api.disable().owner, "typescript")
assert.deepEqual(api.call(input), expected)
console.log(api.status())
JS
```

Keep the lockfile and referenced tarballs together for offline `npm ci`.
For a TypeScript-only installation omit the companion. Keep routing on
TypeScript unless `enable` reports Rust. Remove a companion only after
disabling it and restarting processes that may have cached the addon.
For a new build, verify and install the matching pair in a fresh deployment
and repeat the application tests. Never replace a loaded binary in place.

## Compatibility and limits

The target policy covers macOS arm64 and glibc Linux x64. Both require the
exact build-time Node and Node-API versions. The wrapper also checks the
Darwin major or glibc runtime version. A successful host test covers only
that host. Linux, Intel Macs, Windows, musl and Electron have no execution
evidence from the macOS run. A Node-API version alone is insufficient.
The binding uses synchronous, trusted code in the Node process. Native crashes
are outside the fallback guarantee.

npm may reject an incompatible companion at installation. If the wrapper is
already installed it can continue using TypeScript. Activation checks metadata
and digest before loading, then checks the embedded identity and compares
both implementations with caller-supplied expectations. A failed activation
returns `artifact-unavailable` or `verification-failed`. A thrown live call
disables native dispatch and propagates the failure without retrying the call.
The wrapper must itself be present, trusted and importable.

In a checkout, run `make migration-binding-example MIGRATION_BINDING=work/native-01`
to build and test the pair in a fresh offline npm consumer. Review
`work/native-01/evidence.json`. The same test runs through the installed CLI
during `make migration-qualification`. The example fixture covers wiring.
Before adoption retain your original tests, use representative independent
fixtures, qualify rollback and measure the complete application.
