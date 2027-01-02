# Unified strategy qualification

Private toolkit 0.15.0 adds `rustbucket-implement qualify` for a trusted
Node CLI and `audit-qualification` for offline decision replay. Use it on
a disposable working tree with a separate original reference. A passing
result permits an opt-in pilot only. It does not deploy a patch.

## Try the bundled example

Use Node 26.13.1, npm 11.20.0 and the pinned Rust 1.100.0 toolchain with
a native linker. Install the private tarball in a new consumer. These
commands create two small disposable copies, a candidate and a report.

```sh
npm init -y
npm install --ignore-scripts /absolute/path/rustbucket-migration-0.15.0.tgz
export PATH="$PWD/node_modules/.bin:$PATH"
demo=node_modules/@rustbucket/migration/examples/migration/strategy
node "$demo/setup.mjs" example
rustbucket-implement qualify "$demo/adapter.mjs" example example/run > result.json
pin=$(node -p "require('./result.json').pin")
rustbucket-implement audit-qualification example/run/evidence.json "$pin"
```

Store the pin separately from the report. The command runs real builds
and process trials. Use a fresh output directory for every attempt.
Inspect the candidate patch, generated Rust and adapter before considering
any use outside the disposable tree. Never supply an untrusted repository
or adapter. The adapter can execute arbitrary code with your privileges.

## Adapt a project

Create a trusted ES module using the shipped example as a starting point.
Supply prebuilt, independent copies with identical original source and
compiled module bytes. Keep the output directory outside both copies.
The following exports define the project-specific behavior.

| Export | Contract |
| --- | --- |
| `configure(root, out)` | Return absolute `app` and `base` directories inside root, a relative TypeScript `file`, matching original compiled `module`, an `exports` list and up to 16 jobs. Optional `nodeOptions` applies to the CLI arms. |
| `build({app,env})` | Rebuild the disposable working copy after patch and rollback. Do not reformat source. Use locked dependencies. |
| `verify({root,out,stage,app,env})` | Run the same unmodified suite with the supplied environment. Return a deterministic receipt with positive `passed`, zero `failed` and a SHA-256 `titles` digest. Include skip counts and source hashes. Throw on a failed command. |
| `command({fixture,cwd,dest})` | Synchronously return Node arguments for a fresh process. Use the given new output path. |
| `inspect({fixture,cwd,dest,start,end,stdout,stderr})` | Synchronously check diagnostics and persisted results after exit. Return a deterministic JSON object with a `persisted` SHA-256 digest. Throw on missing files or unexpected behavior. |

The toolkit executes each adapter with the caller's environment. Bound
build and suite timeouts in the adapter. The measured Node processes
are limited to 90 seconds and 8 MiB of output per stream. Keep raw files
private. New projects need their own independent check of stored results.

Each job has a unique lowercase `id`, `train` and `validate` fixture objects
with distinct SHA-256 `digest` values, and a positive integer `horizon`
for expected future launches. The adapter must actually use the declared
inputs and preserve their bytes. Set `optimized: true` only for a real JS
alternative such as the one-row distance scorer. Otherwise the control is
patched with no preload. Use `fixed: "auto"` for the G6.12 fixed distance
threshold, or `"lazy"` (default) to invoke native code on eligible inputs.

## Selection criteria

1. Inspect the supported boundaries and generate Rust, test cases and
   reversible patches. Build release addons and run differential tests.
   Calibrate with fresh processes. Run the baseline suite, patch and
   rebuild the working copy, then run the suite with lazy native routing.
2. Observe the training job if any component passes calibration. Include
   workload routing when enough eligible work is observed. Compare the
   original, optimized JS or patched-off path, fixed and adaptive routes.
3. Run a warmup and ten training blocks, rotating and reversing order.
   Select the lowest median among qualified strategies. Require measured
   dispatch for each eligible route. Rust must beat both the original
   and JS control. JS must beat the original. Require median paired
   ratio at most 0.90, at least nine wins and a p95 ratio at most 1.05.
4. Write the training decision to `JOB.lock.json` before validation.
   Run a new warmup and 20 validation blocks on separate inputs.
   Require 17 wins with the same ratio and tail limits. A failed candidate
   returns to the original. Validation cannot promote a runner-up.
5. Roll back in a finally block. Rebuild, compare original bytes and
   rerun the unchanged tests. Replay each validation fixture on the
   restored application. Reject differences or missing dispatch proof.

Payback is the ceiling of measured one-time setup time divided by median
time saved per launch relative to the original. Setup includes fixture
preparation, code generation, builds, calibration, original and patched
tests and the job's observation and planning. Each class is charged the
full shared setup conservatively. A strategy must recover this amount
within the chosen horizon in both phases. This estimate excludes the
benchmark trials themselves, restoration, engineering, deployment and
ongoing maintenance. It is a local compute estimate, not a business ROI.
Choose a horizon supported by the project's usage data.

## Review and recovery

The evidence file contains individual trials, hashes, dispatch records,
costs, locked rankings and decisions. Offline replay rechecks the supplied
report against the independent pin and recalculates timings and decisions.
Raw artifacts require a separate content check. A digest alone cannot
prove a workload is representative or that an adapter is honest.

The launch JSON is a proposal for a reviewed, freshly patched build.
It references local files. A successful qualification leaves the tested
working tree restored, so the patched route requires a deliberate new
apply and rebuild. For an original decision use the original command
without additional imports. The workflow never publishes or enables a
production route. If interrupted, check the source against the candidate
digests. Use `rustbucket-implement rollback APP BUNDLE CANDIDATE_PIN`
only on the exact patched source and rebuild. Preserve any drift for review.

## Added translation patterns

The generator supports direct string arrows calling `trim()`,
`trimStart()` or `trimEnd()` without arguments and the specific
TypeDoc-style multiline dedent implementation. It matches the syntax
tree and rejects changed control flow. The Rust kernels implement
ECMAScript whitespace, CRLF splitting, blank line behavior, indentation
and UTF-16 substring semantics for the accepted pattern. Unsupported
shapes stay in TypeScript. The existing well-formed UTF-8 byte budget,
fallback and no-replay behavior still apply.
