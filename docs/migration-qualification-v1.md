# G5 · JSON Server qualification and local distribution

[JSON Server](https://github.com/typicode/json-server/tree/89a34a44b7a6a5311dc84f3b8a1b8b45c0905aea)
is an independently maintained MIT-licensed TypeScript REST application. This
qualification uses its 1.0.0-beta.15 source at the linked revision. The runner
checks the archive SHA-256 before extraction, uses the upstream pnpm lockfile,
disables dependency lifecycle scripts and verifies every original file again
after rollback. Upstream source, tests and license stay in the extracted tree.
The archive is fetched at run time. The Rust port follows the upstream
predicate semantics. Its [MIT notice](../qualification/json-server/LICENSE.upstream)
is included with the source and the package.

## Run it

Start with the repository's locked Node dependencies, Node 26.13.1, npm 11.20.0,
rustup with Rust 1.100.0, a native linker, curl and tar. Network access is needed
for GitHub, npm and crates.io. On macOS arm64 or Linux x64 run the following in
the checkout with a new output directory.

```sh
make migration-qualification MIGRATION_PACKAGE=work/qualification-01
```

This builds the JS tools, packs a versioned npm archive, verifies its integrity
and installs it in a fresh temporary consumer outside the checkout with its own
npm cache and pnpm store. The runner prints the consumer path. It retains the
consumer, including the project and referenced reports, for live audits. Save
that path and release the temporary directory when you have finished auditing.
The copied evidence under `verified/` excludes the installed tree and caches.
A live G3 audit needs the original installation. G2 reports also support offline
audit. Use `make migration-pack MIGRATION_PACKAGE=work/pack-01` for packaging
alone. See the bundled README for installation from the tarball.

## What runs

1. The installed qualifier fetches the pinned archive, inventories the TypeScript
   entry point and dependencies, and records decisions specific to this revision.
   It builds the original using the project's locked TypeScript compiler and
   executes all five top-level test files selected by its test script. It also
   runs two tests in the separate adapter file. Upstream's glob omits that file
   and its import repeats the adapters directory. A test-only resolver corrects
   just that specifier for that parent in both runs. All test bytes are unchanged.
2. G2 records independent HTTP expectations for recursive filters, membership,
   text, sorting, ranges, malformed queries, a persisted PATCH and restart.
   The harness uses the real compiled createApp, Service, NormalizedAdapter and
   LowDB JSONFile with loopback readiness and clean shutdown. Production static
   handling needs the project working directory. State is passed separately.
3. Cargo builds the locked Neon 1.1.1 addon from source. A synchronous Node
   module hook redirects only the source and compiled matcher URLs. The original
   HTTP layer, query parser, data writes, IDs, sort and pagination stay in Node.
   Rust evaluates the tree iteratively and handles all ten operators. Live JS
   handles preserve reference equality. JavaScript supplies own enumerable keys,
   primitive and number conversion and Unicode lowercase. String ordering and
   text comparisons use UTF-16. Tests count actual native calls. A deterministic
   additional corpus compares the built matcher directly to the original.
4. G3 checks the build, test and comparison evidence. G4 starts the original,
   writes a row, temporarily withholds the native addon and requires a visible
   refusal to switch. After restoring the same binary, it switches to the
   candidate, reads and updates data, rolls back and updates a third row.
   The runner independently compares the complete JSON file including schema
   metadata. An installed CLI restart repeats both switches and checks the final
   digest. No request is shadowed or replayed by the bridge.

## Interface and limits

The private npm package `@rustbucket/migration` is version 0.14.0 with scope-aware discovery and [typed binding generation](migration-binding-v1.md). The CLI
contracts for commands, HTTP, assessment and adoption are v1. The new
`rustbucket-qualify NEW_DIRECTORY` interface emits
`rustbucket/json-server-qualification-v1` on success, exits nonzero on a failed
check and refuses existing output. Its summary records revision, tools, platform,
test hashes and counts, native calls, binary hash, HTTP observations and rollback.
`rustbucket/install-v1` records the installed version, tarball integrity,
commands, discovery, typed consumer checks, decision audit, opportunity profile and qualification summary. Internal JS modules are not a public API.

The scope is JSON data and ordinary JSON query objects on this pinned app.
Custom prototypes, proxies, getters, non-JSON values, CLI file watching, JSON5,
load limits for arbitrary inputs and other Node versions are unqualified.
There is no speed claim. A successful run demonstrates a particular component
migration and a local package installation. It does not establish broad
application compatibility, Windows support, desktop conversion, registry
publication, upstream endorsement or production readiness.
