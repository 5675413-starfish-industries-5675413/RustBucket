# G6.12 · Translate a collection boundary

The private 0.14.0 toolkit adds `inspect` and `batch` to `rustbucket-implement`.
Use Node 26.13.1, Rust 1.100.0, a native linker, POSIX diff and an unused
output directory. See the [implementation guide](migration-implementation-v1.md)
for the trust model and the separate character-replacement generator. All
execution, including the original module and native code, requires trusted
inputs. Use an isolated copy with no concurrent edits.

## Try a numeric pipeline

Install the [private toolkit](../README.md) and make its local bin directory
available. This example uses a plain TypeScript module that Node can load
directly. Supply your original compiled module for projects that need a build.

```sh
export PATH="$PWD/node_modules/.bin:$PATH"
mkdir app
echo '{"type":"module"}' > app/package.json
cat > app/metrics.ts <<'TS'
export function energy(xs: number[]) {
  return xs.map(x => x - 40).map(x => x * x).reduce((a,b) => a + b, 0)
}
TS
rustbucket-implement inspect app metrics.ts
rustbucket-implement batch app metrics.ts generated energy > generation.json
pin=$(node -p 'require("./generation.json").candidate')
cat generated/energy/component.rs generated/apply.patch generated/rollback.patch
rustbucket-implement build app generated "$pin" metrics.ts > checks.json
verified=$(node -p 'require("./checks.json").verified')
rustbucket-implement apply app generated "$pin" "$verified"
RB_CANDIDATE_PIN="$pin" RB_VERIFIED_PIN="$verified" RB_GENERATED_TRACE="$PWD/trace.jsonl" \
  node --import "$PWD/generated/route.mjs" --input-type=module \
  -e 'import {energy} from "./app/metrics.ts"; console.log(energy(Array(2049).fill(41)))'
cat trace.jsonl
rustbucket-implement rollback app generated "$pin"
```

The expected result is 2049. The trace should show one addon load and three
native calls. Without the preload, the patched source uses its original
expression. Rebuild and restart after editing or restoring a compiled app.
Keep the two pins separately. Never execute a loader from an untrusted bundle.

## How grouping works

Inspection parses the module without running it. It lists supported direct
function exports, their selected patch locations and skipped direct functions.
Its recommendations describe syntactic eligibility. Use [the profiler](migration-opportunity-v1.md)
to prioritize work and measure the actual application before a release.

- **Numeric arrays.** Up to eight unary `map` stages can share one Rust loop.
  Supported operations are numeric literals from 0 to 1000, negation, addition,
  subtraction, multiplication and `Math.abs`. A final ordered sum must start
  from zero. Each batch carries the previous accumulator into the next, so
  the floating-point sum stays in source order. Only dense, plain arrays with
  at most 65,536 finite numbers of magnitude at most one million qualify.
  Sparse arrays, proxies, accessors and out-of-range data stay on the original
  expression. Standard unmodified built-ins and synchronous value semantics
  are assumed. Review the generated patch and ensure these assumptions hold.
- **Weighted edit distance.** The generator matches a two-row recurrence and
  one exact grouping caller, with variable renaming and configurable case and
  substitution costs from 0 to 8. It patches the loop over candidates rather
  than changing direct scalar calls. A batch shares one query across at most
  64 names. The host retains ordering, grouping and ties. Unicode and names
  longer than 256 code units use the scalar TypeScript function. Only use this
  pattern with a pure iterable whose evaluation may safely read ahead.
  The grammar was derived from [TypeDoc's string utilities](https://github.com/TypeStrong/typedoc/blob/6d8c856bbb46b089371952981f113c3e318818fd/src/lib/utils-common/string.ts).
  Other edit-distance implementations need separate support.

## Loading policy and evidence

`RB_BATCH_MODE` defaults to `auto`. Numeric inputs smaller than 1,024 elements
stay on TypeScript. Distance requests start on a one-row JavaScript algorithm.
Once the process has reached 65,536 cumulative cells (query length times
candidate length), the next qualifying batch, including the one crossing
the threshold, loads and checks the addon. These are explicit starting
heuristics, not learned crossover points. The preload checks the pins and
loads JavaScript immediately. Native loading is deferred per export.

`js` forces the JavaScript reference, `scalar` eagerly loads with one item
per dispatch, and `eager` eagerly loads full batches. These controls are
for qualification. The numeric reference interprets the arithmetic tree.
Compare numeric jobs against real optimized host code before drawing any
performance conclusions. The TypeDoc experiment compares a specialized
one-row JS implementation of the same recurrence.

If activation fails before the first live call, auto mode records
`unavailable` and uses the JavaScript reference. Explicit eager controls
fail startup. If dispatch throws, hooks are disabled and the error propagates
without replay. Import `disable` from the generated route for live removal.
The optional JSON-lines trace records loads, calls, item counts, fallback
events and activation state. Keep output files private.

## Reproduce the TypeDoc campaign

Use the [TypeDoc setup](migration-orchestration-v1.md) and pinned archive
on macOS arm64 with pnpm 10.28.0. From RustBucket with dependencies installed,
run the following commands on an idle host with stable power. Allow several
minutes and keep the short temporary directory for independent verification.

```sh
app=$(node qualification/typedoc/setup.mjs typedoc.tgz) || exit 1
make migration-batch-study MIGRATION_PROJECT="$app" MIGRATION_JOURNEY=work/batch-01
```

Set `pin` to the printed study hash, then run both checks.

```sh
node qualification/batch/study.mjs audit work/batch-01/evidence "$pin"
python3 qualification/batch/crosscheck.py "$app" typedoc.tgz work/batch-01/evidence "$pin"
```

The first recomputes the pinned study offline. The second reads the original
archive, restored application, traces, CLI logs and all persisted output.
Sampling uses one warmup block and 20 measured blocks of five modes on four
jobs. Review all results, including negative ones. A job qualifies if auto
beats both original and optimized JavaScript by a paired median of at least
10%, wins at least 17 of 20 blocks and increases nearest-rank p95 by at most
5%. A workload-specific result never promotes a production route. Interrupted
runs require inspecting the retained evidence and checking the patch state.
