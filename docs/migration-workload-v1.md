# Workload-aware launch plans

Use the 0.14.0 private toolkit to prepare a launch **once per workload
class**. Run the application normally for a rejected candidate. Keep a
separate original build for that path. No wrapper process, addon,
RustBucket preload, trace writer or environment variable is required
for an original launch.

## Prepare the decision

Follow [calibration](migration-adaptive-v1.md) through profile audit
on the unmodified project. Use a newly generated bundle, its verified
receipt and independently stored pins. Work only with trusted projects
and binaries. All paths here are absolute.

```sh
rustbucket-implement plan-route "$BUNDLE" "$RB_CANDIDATE_PIN" "$RB_VERIFIED_PIN" \
  "$RB_PROFILE_FILE" "$RB_PROFILE_PIN" > first.json
```

The planner verifies candidate and receipt digests, runtime sources,
profile math, machine fingerprint and current power class. It returns a
JSON object with a mode, ordered export list, evidence pins, Node options
and an environment fragment. If every threshold is null, the mode is
`original` with `nodeOptions: []` and `env: {}`. **Stop there** and keep
the original application unchanged.

An `observe` plan needs one representative job in a disposable patched
build. Use the [apply and rollback commands](migration-adaptive-v1.md).
Rebuild after each edit. Keep the unmodified build available. Configure
the patched child using the plan fields and set `RB_GENERATED_TRACE` to
a new private absolute path. Do not reuse or append to an earlier job's
trace. TypeDoc forks a worker, so its parent and worker each write a row.
Observation does not load a native addon. It uses the verified JS scorer
for eligible string pairs and the source operations for other models.

For a trusted existing Node supervisor, the following example prepares
the child environment once. Start from an environment without any
RustBucket variables or preloads. Preserve legitimate Node options only
when they are matched across the comparison.

```js
function configure(plan, original, patched, cleanEnv, trace) {
  if (plan.mode === "original") return { cwd: original, env: cleanEnv };
  const env = { ...cleanEnv, ...plan.env };
  env.NODE_OPTIONS = [cleanEnv.NODE_OPTIONS, ...plan.nodeOptions]
    .filter(Boolean).join(" ");
  if (trace) env.RB_GENERATED_TRACE = trace;
  return { cwd: patched, env };
}
```

After checking the observation against the original outputs, calculate
and retain its SHA-256 independently. Use the completed trace to produce
the trial plan.

```sh
rustbucket-implement plan-route "$BUNDLE" "$RB_CANDIDATE_PIN" "$RB_VERIFIED_PIN" \
  "$RB_PROFILE_FILE" "$RB_PROFILE_PIN" "$TRACE" "$TRACE_PIN" > trial.json
```

Treat the resulting JSON as trusted deployment configuration. Pin it
outside the writable application. Neither a digest nor a trace proves
that the selected example represents future traffic. Bind the plan to
that job class and application revision in the supervisor. Replan when
inputs, power source, release or host changes. A trace with a wrong pin,
unexpected model, invalid counter or mismatched profile fails planning.
The command verifies the supplied rows. It cannot detect an entire
worker omitted before the trace was pinned.

## Runtime policy

A workload plan considers each export and worker separately. For a
distance batch, work equals query length times the sum of candidate
lengths. Retain at most 32 batches. A query shorter than 16, fewer than
16 candidates, mean candidate length below 16, an unsupported string
or a batch beyond the calibrated maximum breaks the streak. The JS
scorer handles eligible work until the window reaches the measured
cold threshold. Sparse work can revert to JS after the addon has loaded.
The other model families retain their per-input limits. Inactive exports
have no hook. Original source semantics handle unsupported inputs.

The observer counts the work that would have taken the native path.
At least one process must individually project one threshold of such
work to propose a trial. No pooling across processes. A proposal can
still lose at application level. The 32-batch history and minimum shape
limits are explicit engineering heuristics. They have not been calibrated
for arbitrary applications. Per-process verification and lazy loading
remain enabled for trials. If live execution throws, propagate the error
without replay. To stop, launch the original build with the clean
environment, restore source with the pinned rollback command and rebuild.

## Deciding whether to adopt

Measure paired, whole-application runs with fresh validation data,
including startup and all output writes. Retain the unmodified command,
a JS control, fixed and per-batch routing where applicable. Compare
persisted outputs and error behavior before interpreting timings. Include
observation and planning costs separately for short-lived job classes.
For a one-off invocation, leave the application unchanged unless you
already have representative evidence. The command is a planning aid and
never changes a running service or edits application files.
