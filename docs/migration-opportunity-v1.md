# G6.9 · Find migration opportunities

Use `rustbucket-opportunities` from the private 0.14.0 toolkit on Node 26.13.1.
A scan inventories a local project without importing it. A profile runs a
trusted workload, ranks observed functions, estimates the cost of calling
Rust and writes [G6.8 benchmark plans](migration-decision-v1.md). Only
independent fixtures and a separate, successful benchmark can produce a
migration decision. No command edits an implementation or changes traffic.

## From the checkout

Use the [binding prerequisites](migration-binding-v1.md). Choose two unused
paths and run this command from the RustBucket root. The example generates
a local Rust addon and a separate numeric echo calibration. It runs discovery
before providing target names, profiles again with reviewed cases, then
executes a generated six-strategy comparison. A run may take several minutes.

```sh
make migration-opportunity-example MIGRATION_BINDING=work/device-bind-01 MIGRATION_OPPORTUNITY=work/device-study-01
cat work/device-study-01/readings/discovery/opportunities.md
cat work/device-study-01/readings/check/evidence/decision.md
```

To use individual commands from the checkout, run `npm run build` with
the locked dependencies installed. Replace `rustbucket-opportunities` below
with `node distribution/opportunity/cli.mjs`. The scan, profile, audit
and bench commands also have Make targets.

## Your own project

Choose a focused project directory. Keep all output directories **outside**
that directory and use a new directory for each command that creates output.
Only use trusted application code, native builds and sanitized inputs. Profile
runs project code four times and bench runs it repeatedly. Use read-only
workloads with deterministic results. Never replay production writes.

```sh
rustbucket-opportunities scan ./project ./inventory-01
```

Inspect `scan.json`. The scanner uses the discovery inventory, TypeScript
parser and lexical scope resolver. It covers named top-level declarations
and function-valued variables in JS, MJS, TS and MTS files. It keeps
skipped paths and unsupported or unparsed files visible. Supported direct
exports are synchronous functions or const arrows taking one value.
Re-exports, receivers, async functions, generators, rest arguments and
some apparent effects need manual review. These checks cannot prove purity,
especially through aliases and transitive dependencies. The executable
files must run directly under Node. Prefer compiled JS for transformed
TypeScript. V8 positions identify the loaded file. There is no source-map
remapping or automatic attribution across workers, renderers or native code.

Create a driver in the project root. It must export `run()`. Import and
fixture setup before the call are excluded. The runner awaits the result
and checks the whole returned JSON value against the independent expected
value on each launch. A small standalone example follows.

**project/kernel.mjs**

```js
export function advance(n) {
  for (let i = 0; i < 5000; i++) n = (n + 1) % 1000003
  return n
}
```

**project/workload.mjs**

```js
import { advance } from "./kernel.mjs"
export function run() {
  let value = 42
  for (let i = 0; i < 40000; i++) value = advance(value) - 5000
  return value
}
```

**project/profile.json**

```json
{
  "schema": "rustbucket/profile-v1",
  "entry": "workload.mjs",
  "expected": 42,
  "timeoutMs": 10000,
  "targets": []
}
```

Start without candidate labels. Calibration is optional. It builds a locked
Neon value round-trip using Rust 1.100.0 and can be reused on this host.
Omitting the last argument to profile removes the native-build requirement.
Without calibration the report provides a break-even budget and leaves
binding estimates blank.

```sh
rustbucket-opportunities calibrate ./probe-01
rustbucket-opportunities profile project/profile.json ./discovery-01 ./probe-01
cat discovery-01/opportunities.md
```

Review the ranked list and the generated adapter for each candidate.
Drafts have empty workload lists. The tool never uses a candidate's own
answer as its oracle. To qualify `advance`, create **project/cases.json**.

```json
{
  "activation": [],
  "workloads": [
    {"id":"regular","primary":true,"items":1,"repeats":128,"input":42,"expected":5042},
    {"id":"wrap","primary":true,"items":1,"repeats":128,"input":1000000,"expected":4997}
  ]
}
```

Replace the empty `targets` array with the following array, then collect
a fresh profile. Review the generated code before running bench.

```json
[{"file":"kernel.mjs","name":"advance","fixtures":"cases.json"}]
```

```sh
rustbucket-opportunities profile project/profile.json ./profile-01 ./probe-01 > receipt.json
PIN=$(node -p "require('./receipt.json').indexSha256")
ID=$(node -p "require('./receipt.json').ready[0]")
rustbucket-opportunities audit ./profile-01 "$PIN"
cat "profile-01/plans/$ID/plan.json"
rustbucket-opportunities bench ./profile-01 "$PIN" "$ID" ./project ./job-01 > decision-receipt.json
DECISION=$(node -p "require('./decision-receipt.json').indexSha256")
rustbucket-opportunities link ./profile-01 "$PIN" "$ID" ./job-01/evidence "$DECISION"
cat job-01/evidence/decision.md
```

With multiple ready targets, select the ID for the reviewed file, function
and line. If there are no ready targets, inspect the reason codes. Without
a replacement this example identifies whether to investigate the component
or surrounding work. For optimized TypeScript set `optimized` to true and
`helpers` to a local module exporting `optimized`. Flags `prepare` and
`finish` select optional same-named exports. For a Rust candidate also
provide `binding` (a generated directory), `widths` such as `[1,64]`,
helper exports `split` and `merge`, and independent activation cases as
described in the decision guide. The original call always comes from the
profiled export. The driver and benchmark have different roles. Ensure
their inputs represent the same application use case.

## How to interpret a ranking

- Three fresh processes sample V8 at a requested 500 µs interval. A fourth
  uses precise function coverage for call counts. Coverage timing does not
  enter the cost estimate. Match samples by file, name and declaration
  header. Require one exact function range for the count. Missing and
  ambiguous matches remain unqualified.
- Each sample credits every distinct matched ancestor once. Recursive calls
  do not multiply a sample. Inclusive share measures a boundary's total
  work. Self share excludes descendants. The JSON also records the nearest
  recognized ancestor and unassigned samples. Nested shares overlap.
- At least two of three profiles must each contain 100 non-idle samples,
  ten inclusive hits and 5% inclusive share. Eligible functions come first,
  ordered by median inclusive share, median attributed time and stable ID.
  Workload-driver functions, unsupported boundaries and thin evidence are
  withheld. No timing or calibration predicts the correctness of a port.
- Multiply each launch's elapsed time by its inclusive share and take the
  median. Divide that estimate by observed calls for a rough budget per
  invocation. Calibration measures nine windows of 512 verified native
  calls at each of zero, one and 64 numbers, rotating their order after
  warm-up. The scalar scenario multiplies calls by median one-number
  round-trip time. The batch scenario charges one 64-number call per group
  of up to 64 independent invocations. When the scalar proxy exceeds the
  budget, test batching or TypeScript first. Independence and batchability
  require review. Numeric echo includes validation and conversion. It does
  not model a specific payload, algorithm or application speedup.
- Sampling error, async waiting, GC, inlining, JIT, CPU frequency and
  background activity can affect attribution. Repeat on representative
  inputs. Keep the host and reported power source fixed for profiling and
  the linked comparison. Only the decision CLI can recommend a Rust pilot.

## Trust and limits

The driver timeout is 100–60,000 ms per launch. Worker old space is 384 MiB
and captured output is bounded at 8 MiB. These are resource limits, not a
sandbox. The CLI accepts up to 16 targets, 2,000 scanned functions and
128 benchmark source files. Use a small self-contained subtree with simple
relative paths. Dependencies outside the inventory, environment variables,
custom loaders, symlinked modules and external files are outside the guarantee.
The staging copy includes inventoried source, manifests, locks and selected
generated binding files. It does not install dependencies or copy arbitrary
runtime assets. Build or package such components separately first.

Store both receipts separately. Audit recomputes rankings, estimates and
plans from indexed observations. Link verifies both pins, runtime, power,
plan, fixtures, adapter and source digests. The adapter includes a digest of
the profile that generated it. Neither offline command imports project code.
The evidence contains project metadata, expectations, profiler frames and
fixture data. Keep it private. A failure leaves diagnostics in the output
directory. Use a fresh path after correcting the problem. Pins detect changes
against a trusted receipt and do not authenticate the machine.
