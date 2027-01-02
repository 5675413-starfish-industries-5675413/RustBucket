# Plan and rehearse a repository migration

Private CLI 0.16.0 adds `sequence` alongside the existing single-project
`plan`. Use Node 26.13.1 and the [CLI installation instructions](migration-cli-v1.md).
Work outside the application. Keep the printed SHA-256 pins separately.
The scope scanner records its own code identity. Generate fresh scopes
after changing CLI versions and retain older evidence with its original tool.

## Build a review plan

```sh
rustbucket scope /absolute/path/to/app scopes > scope-result.json
scope_pin=$(node -p 'require("./scope-result.json").pin')
rustbucket sequence scopes "$scope_pin" plan > sequence-result.json
plan_pin=$(node -p 'require("./sequence-result.json").pin')
rustbucket sequence audit plan "$plan_pin"
```

Planning runs no project code. It [replays the scope](migration-repository-v1.md)
and emits `plan.json` and `review.md`. Audit replays the live inputs and
checks both files. Use the original paths and an unchanged checkout.
In a RustBucket source checkout, `python3 qualification/cli/verify-sequence.py
PLAN PIN` independently checks graph coverage, cycle membership, wave
ordering, check commands, downstream coverage and rollback order against
the pinned index. Run the CLI audit first for source and tool freshness.

## Read the sequence

1. Review `candidates`. Smaller priority tuples rank first, in order of
   patchable non-test path, available owner assessment, fewer missing
   assessments across affected components, presence of test path hints,
   fewer affected components, then fewer findings and cross-component links.
   File and export names resolve ties. A test path is a hint. Establish
   actual coverage before migration. Rank estimates review effort only.
   Measure real workloads to justify replacing any implementation.
2. Follow `waves` in order. Each unit groups mutually dependent components,
   including split cycles. Dependencies come first. Within a wave the best
   candidate rank comes first. Review a cycle together even when retaining
   some of its components in TypeScript. Retain unselected dependencies.
3. For a candidate unit, follow `verify.checkOrder` to look up `checks`
   by component ID. This includes all transitive consumers, once each.
   Inspect test paths, blocked decisions and boundary links. Use the audit
   arguments to check G3 evidence. Supply missing commands in separately
   reviewed assessment drafts. Null arguments indicate incomplete checks.
4. Apply the `verification` stages to those checks. Run reviewed original
   build and test commands before changes. Run the replacement commands
   after each selected wave and verify the original behavior, including
   independently inspecting persisted data. If anything fails, stop and
   restore in `rollback` order, then repeat the original checks. A sequence
   never approves a cutover or runs suggested package scripts.

Planning retains the scope limits, caps impact traversal at two million
member and consumer visits and caps the plan and review at 32 MiB and
4 MiB respectively. Narrow the root when a budget is exceeded.

## Opt in to a coordinated native rehearsal

Use only trusted code, addons, reviewed inputs and a disposable environment.
The probe runs with the caller's permissions. A copy is not a sandbox.
Include a deterministic JS probe in the application before scoping. It must
exercise the selected exports, assert their behavior and print a nonempty
stable result. Node imports this file in a fresh process per observation.
The staged tree includes the scope inventory and verified original modules.
Dependencies, assets outside that inventory and build outputs other than
those modules are omitted. Use self-contained probes with Node-loadable
sources. No package installation occurs.

For each selected source, use the generated `generate` argument list with a
new output directory. Combine exports in one batch per file. For example,
for a Node-compatible TypeScript module with the export `left`:

```sh
rustbucket implement batch "$APP" core/left.ts left-build left > left.json
candidate=$(node -p 'require("./left.json").candidate')
rustbucket implement build "$APP" left-build "$candidate" core/left.ts > verified.json
```

The build requires Rust, Cargo, a linker and the locked crate sources.
Create a reviewed bundle beside the build directories. Substitute the
plan pin, each build's candidate pin and its `verified` receipt pin.
Paths are relative to the bundle. Choose 1–32 distinct source files.
Duplicate dispatch keys and test-only sources are rejected.

```json
{
  "schema": "rustbucket/rehearsal-v1",
  "plan": "<plan pin>",
  "probe": "tests/check.mjs",
  "patches": [
    {"directory": "left-build", "candidate": "<candidate pin>", "verified": "<verified pin>"},
    {"directory": "right-build", "candidate": "<candidate pin>", "verified": "<verified pin>"}
  ]
}
```

```sh
bundle_pin=$(node -p 'require("node:crypto").hash("sha256",require("node:fs").readFileSync("bundle.json"))')
rustbucket sequence rehearse plan "$plan_pin" bundle.json "$bundle_pin" trial --run-probe
```

The coordinator creates a private staged copy, observes the original,
applies verified patches in dependency order and activates all selected
bindings through each wave in a fresh process. Eager routing tests native
dispatch. Every selected export must reach Rust, with no JS fallback,
and stdout must match the original byte for byte. Probes have 30 seconds
and a 1 MiB output limit. The staged inventory is capped at 192 MiB.
The probe must leave the staged tree unchanged.

After success or a handled failure, the coordinator tries all attempted
patches in reverse order. It preserves unknown edits as conflicts, checks
staged hashes, repeats the baseline observation and replays the live plan.
Inspect `trial/result.json` for per-wave counters, digests, failed checks
and rollback status. A failed rehearsal exits nonzero even if restoration
succeeds. Invalid inputs may fail before a trial starts. An interrupted
process can leave a partial disposable copy. Inspect it and start in a
fresh output directory. The patcher never targets the source checkout.
External writes, persistent data and running production processes require
their own verified recovery procedures. Passing this probe does not prove
full application equivalence, performance or deployment readiness.

For a complete two-addon example with failure controls, run
`node qualification/cli/sequence-native.mjs work/sequence-example`
in a built RustBucket checkout. Keep the output directory new.
