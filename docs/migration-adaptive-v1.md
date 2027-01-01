# Measured activation for generated candidates

Use the private toolkit with a trusted application, its matching unpatched
compiled module and a new directory outside the application. Generation,
build, profiling and activation execute local code. Inspect the generated
patch, kernels, addon and tests before enabling any route.

```sh
rustbucket-implement inspect "$APP" src/utils.ts
rustbucket-implement batch "$APP" src/utils.ts "$BUNDLE" equalizeWhitespace isMultiline
# Save the printed candidate digest in RB_CANDIDATE_PIN.
rustbucket-implement build "$APP" "$BUNDLE" "$RB_CANDIDATE_PIN" dist/cjs/utils.js
# Save the verified digest in RB_VERIFIED_PIN. Choose an unused absolute file path.
rustbucket-implement calibrate "$APP" "$BUNDLE" "$RB_CANDIDATE_PIN" "$RB_VERIFIED_PIN" "$RB_PROFILE_FILE"
# Save the printed profile digest in RB_PROFILE_PIN independently.
rustbucket-implement audit-profile "$RB_PROFILE_FILE" "$RB_PROFILE_PIN"
```

When all thresholds are null, leave the application unchanged. For a
qualified candidate, use the following sequence in a disposable checkout.
Rebuild after applying the patch and after restoring the original.

```sh
rustbucket-implement apply "$APP" "$BUNDLE" "$RB_CANDIDATE_PIN" "$RB_VERIFIED_PIN"
# Rebuild the application here before the opt-in trial.
export RB_CANDIDATE_PIN RB_VERIFIED_PIN RB_PROFILE_FILE RB_PROFILE_PIN
RB_BATCH_MODE=adaptive node --import "$BUNDLE/route.mjs" "$ENTRY"
rustbucket-implement rollback "$APP" "$BUNDLE" "$RB_CANDIDATE_PIN"
```

Without the preload, the patch retains the source expression. Set
`RB_GENERATED_TRACE` to a fresh JSONL path for counters. The `lazy` mode
forces activation at the first eligible call for comparisons. Legacy
`auto` keeps the G6.12 heuristics and bypasses both new text operations.
In adaptive mode a missing or mismatched profile fails preload. Bounds
and eligibility apply on every invocation, including after native loading.
Unavailable addons fall back before live work. A live failure disables
the hooks and propagates the error without replay.

## What is measured

Each export gets six sizes, six alternating cold pairs per size and
separate training and holdout inputs. Each arm runs in its own Node
process. Timing covers the first call with lazy verification, loading,
validation and batching. Process startup, module import, fixture creation,
profile parsing and hashing the output are outside this component timer.
The paired outputs must match and native call counts must agree with
batch sizes. The runtime checks host OS, kernel release, CPU model and
count, architecture, Node and V8 plus the candidate and verified receipt.
Calibration checks power source at bucket boundaries and records it.
Recalibrate after changes to power, hardware or workload. Runtime does
not query power. A digest establishes integrity only when sourced
independently. Audit replays decisions from recorded pairs, without
authenticating a machine or rerunning benchmarks.

The median native/control ratio must be at most 0.90 with five of six
wins and no ratio above 1.15. Require at least two consecutive passing
sizes through the maximum. Holdout may veto the proposed suffix and
cannot shift it. A null threshold routes to JS. Within a passing suffix
the policy interpolates between tested sizes. Verify the full application
separately before adoption, including the overhead of the preload.

| Recognized input | Unit | Control |
| --- | --- | --- |
| Weighted distance | DP cells per batch, up to 64 names | One-row JS |
| Numeric map or sum | Array length up to 65,536 | Original export |
| Collapse whitespace | UTF-16 units per string | Original export |
| Test for line feed | UTF-16 units per string | Original export |

Only exported synchronous const arrows of the form
`(s: string) => s.replace(/\s+/gu, " ")` (also g or ug) and
`(s: string) => /\n/.test(s)` qualify for text generation.
The contract requires ordinary builtins and well-formed strings of at
most 1 MiB in UTF-8. Other inputs stay in TypeScript. The whitespace
kernel treats BOM as whitespace and preserves U+0085. The calibration
uses repeated words and long gaps. Short tokens and long runs behave
differently even at identical input sizes. Distance calibration uses
full equal-length ASCII batches. Partial or heterogeneous batches, real
documents and other hardware require independent application evidence.
