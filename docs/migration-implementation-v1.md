# G6.11 · Generate a candidate and decide whether to use it

The private 0.14.0 toolkit adds `rustbucket-implement`. This first generator
recognizes a small subset of TypeScript. It parses a direct, synchronous,
single-string export whose only statement returns `text.replace(...)`.
The pattern must be a global, positive, printable ASCII character class
without ranges. Replacements are literal strings (including `$&` and `$$`)
or lookups in a private, complete, literal constant table. Unsupported
patterns, mutation of the table, arbitrary callbacks, additional statements
and missing types stop generation. Review the inferred mapping, generated
Rust and tests. Use the [manual binding workflow](migration-binding-v1.md)
for other algorithms.

## Use your own module

Use Node 26.13.1, Rust 1.100.0, a linker and POSIX diff. Install the private
tarball following the [toolkit guide](../README.md). Use a clean disposable
copy and a new sibling output directory. The example assumes your project
exports `escapeText` from `src/text.ts`. Build the original first. The
compiled module must expose the actual original functions. Generation parses
source without importing it. Build and test execute trusted local code.

```sh
export PATH="$PWD/node_modules/.bin:$PATH"
rustbucket-implement generate app src/text.ts proposed escapeText > generated.json
pin=$(node -p 'require("./generated.json").candidate')
cat proposed/escapeText/component.rs proposed/apply.patch proposed/rollback.patch
rustbucket-implement build app proposed "$pin" dist/text.js > checked.json
verified=$(node -p 'require("./checked.json").verified')
rustbucket-implement apply app proposed "$pin" "$verified"
```

Rebuild using the project's normal command. Run the tests first with no
preload to check the default TypeScript path. In a separate process, opt in
for a trusted command with the generated loader. Use absolute paths for
the loader. For a CLI that forks Node, propagate the preload to children
with NODE_OPTIONS, as in the reference campaign.

```sh
RB_CANDIDATE_PIN="$pin" RB_VERIFIED_PIN="$verified" \
RB_GENERATED_TRACE="$PWD/dispatch.jsonl" \
node --import "$PWD/proposed/route.mjs" app/dist/main.js
rustbucket-implement rollback app proposed "$pin"
```

Rebuild, restart without the preload and rerun the original suite. Importing
`disable` from the loader also removes owned hooks in the current process.
Rollback uses the candidate receipt independently of the native artifact.
The CLI verifies file hashes before and after editing, rejects symlinks,
uses a same-directory rename and refuses stale content. Keep exclusive
access during edits. A rename cannot prevent a simultaneous writer.
Keep the source under version control and retain both pins separately.
Patches are for review. Applying a diff manually bypasses these checks.

Each generated test compares the actual export, a table-based expectation
and the release addon, including ASCII, NUL, multibyte text, all matched
pairs, a fixed seeded corpus and the size boundary. Unpaired surrogates,
non-strings and inputs over 32 KiB stay on TypeScript. A native error disables
routing and propagates without replay. An invalid preload fails startup.
Never preload an untrusted module. File integrity checks assume trusted code,
standard JavaScript built-ins and honest build inputs. They cannot establish
that a stale compiled module really came from a given source.

## Reproduce the TypeDoc application study

From a built RustBucket checkout, use the pinned archive, prerequisites
and short-path setup in the [TypeDoc guide](migration-orchestration-v1.md).
Start with a fresh app. The study needs space for three copies and the
output from every render. Keep the host idle and on one power source.

```sh
app=$(node qualification/typedoc/setup.mjs typedoc.tgz) || exit 1
make migration-implementation-study MIGRATION_PROJECT="$app" MIGRATION_JOURNEY=work/cli-01
node qualification/implementation/study.mjs audit work/cli-01/evidence "$receipt"
python3 qualification/implementation/crosscheck.py "$app" typedoc.tgz work/cli-01/evidence "$receipt"
```

Set `receipt` to the printed study pin before the audit. The Python check
requires the retained application, logs and render directories. The offline
Node audit requires only the evidence directory, the pin and matching tools.

The four arms are unmodified TypeDoc, generated patch with hooks off, the
same patch with both Rust hooks on, and the previous handwritten Rust scorer
on its own. Each fresh CLI process runs a full API HTML build, an include-region
documentation fixture or an invalid-option request. The include fixture has
a dedicated tsconfig because TypeDoc's default build excludes its test sources.
The timer spans parent launch through child exit, including module loading,
dispatch instrumentation, conversion and writes. Verification runs outside
that window. The output tree comparison checks every file, verifying sitemap
timestamps against the launch interval before substituting a fixed value.
The diagnostic comparison normalizes output and config paths and debug times.

One warmup block precedes 12 balanced blocks. Each arm appears three times
in each position per workload. A pilot requires a paired median elapsed
ratio at most 0.90, at least 10 wins and a maximum time ratio at most 1.05
on **each** workload versus the original. No workload weighting, CPU or
memory improvement is inferred. The runner restores and rebuilds the source
after measurement, tests cold behavior and retains failure evidence. If an
interruption leaves a patch, use the recorded pins and rollback command on
the disposable app. No automatic production promotion occurs.
