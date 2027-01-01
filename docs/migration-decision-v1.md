# Decide whether to migrate a synchronous component

Use `rustbucket-decide` from the private 0.14.0 package with Node 26.13.1.
Start with a TypeScript implementation and independent expected results. Add
an optimized implementation and a [generated Rust binding](migration-binding-v1.md)
when available. The command produces an advisory Markdown report, raw
measurements, a machine-readable decision and a digest for an offline audit.
It never changes the application or its routing.

## First run

In the RustBucket checkout with the [binding prerequisites](migration-binding-v1.md)
installed, choose new directories. This builds and checks a real addon,
generates a readings fixture and compares six strategies.

```sh
make migration-decision-example MIGRATION_BINDING=work/readings-01 MIGRATION_DECISION=work/decision-01
cat work/decision-01/decision.md
```

Save the printed `indexSha256` outside the results directory. Run
`make migration-decision-audit MIGRATION_DECISION=work/decision-01 MIGRATION_DECISION_PIN="$PIN"`
with that saved value. The direct checkout equivalent of `rustbucket-decide`
is `node distribution/decision/cli.mjs`. To use your own plan, run
`make migration-decision MIGRATION_DECISION_PLAN=/path/plan.json MIGRATION_DECISION=work/run-01`.

## Try a standalone project

With the installed package on PATH, save the following three files together.
The tiny example checks the interface. Use representative, independently
reviewed fixtures for a real decision. The plan declares every source imported
by the adapter, including runtime configuration. Paths are relative to the plan
directory and must be regular files without symlinks or parent traversal.

**plan.json**

```json
{
  "schema": "rustbucket/decision-v1",
  "component": "totals",
  "adapter": "adapter.mjs",
  "sources": [],
  "fixtures": "fixtures.json",
  "binding": null,
  "widths": [],
  "optimized": true,
  "timeoutMs": 10000
}
```

**adapter.mjs**

```js
export const prepare = JSON.parse
export const original = values => values.reduce((a, b) => a + b, 0)
export function optimized(values) {
  let total = 0
  for (const n of values) total += n
  return total
}
```

**fixtures.json**

```json
{
  "activation": [],
  "workloads": [
    {"id":"small","primary":true,"items":4,"repeats":512,
     "input":"[5,7,11,13]","expected":36}
  ]
}
```

```sh
rustbucket-decide run plan.json review-01 > receipt.json
cat review-01/decision.md
PIN=$(node -p "require('./receipt.json').indexSha256")
rustbucket-decide audit review-01 "$PIN"
```

For direct input, omit `prepare`. Optionally export `finish(result)` for
application work after the component. Both default to identity. Export
`original` and, if enabled, `optimized`. Use compiled TypeScript or a Node
module. Only trusted synchronous, deterministic, side-effect-free functions
on JSON values are supported. Provide stable, independent expectations for
each whole job. Do not benchmark writes, HTTP requests, promises, live
customer data or stateful callbacks here. For application behavior and
persistence use the separate command and HTTP verification gates.

## Add native strategies

Set `binding` to a local directory built by `rustbucket-bind generate` and
its generated build script. Set `widths` to an increasing list beginning
with 1, for example `[1,64,512]`. Provide 1–1,000 independent activation
cases in `fixtures.json`, each with `input` and `expected` for a single
binding call. The function `original` must also handle these requests.

- Export `split(prepared, width)` returning an ordered array of requests.
  Each job must dispatch exactly `ceil(items / width)` calls. Preserve any
  query parameters and test partial final chunks.
- Export `merge(results)` to restore the full output before `finish`. An
  algorithm whose results depend on cross-chunk state may need a different
  boundary. The tool never assumes that arbitrary reductions can be split.
- For each width, the runner invokes the same generated wrapper with the
  TypeScript owner and with verified Rust. Both perform the same splitting,
  validation and merging. The runner counts wrapper calls and actual
  TypeScript callbacks, checks ownership, disables native execution and
  repeats each workload through the disabled bridge.
- The packaged `examples/migration/decision/adapter.mjs` and `setup.mjs`
  show the readings contract with integer totals and without calibration.
  Use a copy of the corresponding compiled binding example. Never reuse
  its fixture assumptions for your own contract.

Use 1–12 workload IDs, including at least one primary. IDs start with a lowercase
letter and contain up to 48 lowercase letters, digits or hyphens. Workloads
have 1–1,000,000 items and 1–1,024 jobs per window. The product is bounded at
two million items and 16 MiB of serialized workload data per window. The
manifest including fixtures must fit in 8 MiB. Up to four widths of at most
65,536 items are supported. Each child has a 384 MiB V8 old-space limit,
bounded output and a 100–120,000 ms timeout. These limits are not a sandbox.
An adapter can execute arbitrary code. Run only trusted projects in isolation.

## Read the evidence

The runner balances process position and predecessor across complete blocks,
at least 12 per strategy. Workload order rotates by block. Inputs are cloned
outside timing. Each process runs two warm-up windows, five measured windows
and three separate stage probes per workload. Every invocation must match
the independent expected value, including array order, and leave its input
unchanged. Preparation, component and finishing probes include clock overhead.
An omitted optional stage is recorded as null and displayed as a dash.
Implemented stages require positive probe time. They identify where to profile next. The whole-job path avoids those probes.

Times and process CPU are medians of per-process medians divided by repeats.
RSS is the median of per-process median samples after measured windows.
It includes the runtime and retained data. It is not a peak or allocation
profile. The p95 is nearest-rank across measured **window averages**, so
it can hide individual slow calls. Paired ratios divide within each block
before taking the median. A value below one favors the candidate. Wrapped
TypeScript measures the combined chunking, validation and merging path.
Rust versus that control combines conversion, native execution and return
costs. These observations cannot isolate a single FFI instruction or prove
the cause of a bottleneck.

Each primary workload must meet all thresholds against each required control.
Median measured windows must reach 0.5 ms. The paired time ratio must be at
most 0.90, with wins in at least five sixths of blocks. Pooled p95 and paired
CPU may rise at most 5% and median RSS at most 10 MiB. Secondary workloads
are diagnostic. A speedup on one workload cannot offset a failure on another.

| Recommendation | Meaning |
| --- | --- |
| `pilot-rust` | One width cleared original, optimized and same-width wrapped TypeScript. The eligible width with the lowest worst primary ratio wins. Check it in the host application next. |
| `optimize-typescript` | The optimized implementation cleared the original across primary workloads and Rust did not qualify. Verify the optimization in the application. |
| `retain-typescript` | Evidence favors keeping the original or profiling surrounding work first. |
| `investigate` | Inspect the reported reason. Examples include short windows, mixed gains, a missing optimized control for a promising port or a component worth profiling before writing Rust. CI always returns this action. |

An invalid series yields a nonzero exit and preserves failure information.
Never choose the most favorable retry. Keep the printed pin, fixtures,
failed runs and report private. The audit uses the same runner version and
the supplied pin to check hashes, recompute ordered trials, thresholds,
decision and Markdown without executing project code. It cannot authenticate
a substituted pin, unlisted dependencies or the truthfulness of an adapter.
The manifest includes host and power information. Missing power telemetry,
background activity, JIT, GC and uncontrolled thermals limit interpretation.
No startup, UI, child-process CPU, persistence or deployment claim follows
from this screen. Require original tests, representative application loads,
side-effect checks and an operational rollback before any rollout.
