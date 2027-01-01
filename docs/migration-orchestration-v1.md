# G6.10 · Qualify a migration end to end

Run `rustbucket-migrate` on a **trusted, disposable** checkout with a reviewed
recipe. The command links static discovery, two profiles, a developer-written
Rust implementation, comparison against TypeScript, temporary adoption and
rollback. It leaves the application on TypeScript. No production route, release
or Git operation is performed by the orchestrator.

## Reproduce TypeDoc

The reference app is [TypeDoc 0.28.20](https://github.com/TypeStrong/typedoc/tree/6d8c856bbb46b089371952981f113c3e318818fd)
(Apache-2.0). It is downloaded separately. Use macOS arm64, Node 26.13.1,
npm 11.20.0, pnpm 10.28.0, Rust 1.100.0, a native linker, Git, curl and tar.
Allow local sockets, temporary Git fixtures and access to package registries.
Keep the host idle and its power source unchanged. Choose unused output paths.
From a fresh consumer with the [private toolkit](../README.md) installed:

```sh
export PATH="$PWD/node_modules/.bin:$PATH"
recipe="$PWD/node_modules/@rustbucket/migration/qualification/typedoc"
revision=6d8c856bbb46b089371952981f113c3e318818fd
curl -fsSL --retry 2 "https://codeload.github.com/TypeStrong/typedoc/tar.gz/$revision" -o typedoc.tgz
app=$(node "$recipe/setup.mjs" typedoc.tgz) || exit 1
rustbucket-migrate run "$recipe" "$app" study > receipt.json || exit 1
pin=$(node -p 'require("./receipt.json").indexSha256')
rustbucket-migrate audit study/evidence "$pin"
cat study/evidence/benchmark/evidence/decision.md
```

The setup command checks SHA-256
`80e7806164ff700a149ad910332abd64e7d40d242d8e803e63586079863480f4`,
creates a short temporary path for Unix sockets, and uses the frozen pnpm
lockfile with lifecycle scripts disabled. The upstream test runner creates Git
fixtures in temporary directories. Keep the parent of `$app` for its suite
reports, rendered documentation, process traces and logs.

In the RustBucket checkout, use `recipe="$PWD/qualification/typedoc"` with
the same setup command. Run `npm run build` and substitute
`node distribution/orchestrate.mjs` for the installed command. The Make targets
`migration-orchestrate MIGRATION_PROJECT="$app" MIGRATION_JOURNEY=work/study`
and `migration-orchestration-audit MIGRATION_JOURNEY=work/study MIGRATION_JOURNEY_PIN="$pin"`
also build the CLI.

## What the example measures

The library scan covers `src/lib`. The timed workload covers a smaller,
explicit selection of modules. The original two-argument `editDistance`
requires a reviewed boundary. A pure one-argument adapter scores a query
against a list. The first profile receives no target labels. It executes
120 rounds, each with two scoring jobs, five HTML escapes and five comment
dedents. Their frequencies are synthetic. CPU shares describe this mixture
only. Alternate candidates and rejection reasons stay in the reports.

One fixture uses TypeDoc's 111 option names. The second uses 98 exported API
names as anchor-like input. An independent full matrix supplies expected
scores. The [decision runner](migration-decision-v1.md) compares the upstream
algorithm, one-row optimized JavaScript, wrapped TypeScript and Rust at
widths 1 and 64. The screen excludes CLI startup, loading, documentation
rendering and I/O. A positive screen warrants further investigation on real
loads. A different outcome still permits the isolated rollback rehearsal.
No result automatically authorizes adoption.

A temporary source overlay leaves suggestion grouping, ties and order under
TypeDoc's control. The preload hook verifies three activation cases before
claiming its process-local slot. It accepts ASCII queries and names of up
to 256 bytes and lists of 1–4096 names. A single pass materializes the
iterable. Unicode, oversized and empty inputs use the original algorithm.
Native batches hold at most 64 names. Native errors disable dispatch and
propagate without replay. The hook counts batches and fallback requests.
Test sources, suite titles, pending cases, error output, suggestion probes
and rendered JSON must match. Tests exercise bad activation, live disable,
re-enable and a cold rebuild after restoring the source. A crash can leave
temporary files behind. Discard the disposable tree before retrying.

## Adapt the workflow

1. Start with `rustbucket-opportunities scan` and a trusted workload. Select
   one pure, synchronous, bounded component. Review the source and tests.
   Copy the TypeDoc recipe and replace its app-specific files. The CLI
   executes arbitrary hooks and native code with your local permissions.
2. In `recipe.json`, set `library` relative to the app, `source` relative to
   the library and `symbol` to the unique original declaration. Supply
   `application`, the [reviewed target](migration-opportunity-v1.md), and
   extra relative recipe inputs for hashing. Use a generated binding named
   `generated`, a matching exported name and an optimized control. Supply
   `contract.ts` and `component.rs` per the [binding guide](migration-binding-v1.md).
3. Implement `prepare.mjs APP NEW_PROJECT`. Stage only the required source
   modules, fixtures, control helpers and a `blind.json` profile with empty
   targets. Write diagnostics to stderr. Stage no generated addon. The
   first eligible candidate must match the reviewed target in both profiles.
   A mismatch stops the study for review. Read `blind/opportunities.md`
   and `proposal.json` for the selection, alternative IDs and obligations.
4. Implement `verify.mjs STAGE APP PROJECT` for `baseline`, `adoption` and
   `rollback`. The project is created after baseline. Write one JSON object
   to stdout with stage, positive integer passes and checks, pending count,
   zero failures, SHA-256 strings for files, titles and observations, and
   nativeCalls. Adoption requires positive native coverage and
   `rollback: "verified"` after a live rollback probe. The other stages must
   record zero native calls. Restore edits in a finally block. The controller
   also attempts cold rollback after a failed adoption. Leave a failed run
   intact, including invalid.json, and investigate before a fresh attempt.

Keep the printed journey hash independently. Archive `evidence/` excluding
`benchmark/project/`, which contains executable staging files. Audit uses
the pinned receipt, the two profile indexes, source and fixture digests,
application receipts and the full decision evidence. It runs no project
hooks. It cannot authenticate a replaced pin, prove hook honesty, infer
coverage of unlisted files or guarantee production safety. Keep artifacts
private and inspect them for paths, source names and workload data.
