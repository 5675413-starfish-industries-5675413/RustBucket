# Migration assessment and agent handoff — G3

G3 turns an explicit project inventory into source evidence, boundary decisions,
a developer/agent handoff and resumable verification tasks. It uses the existing
G1 command and G2 HTTP runners. It does not translate TypeScript, launch an agent,
install dependencies, rewrite source or route production traffic.

## Working examples

With the repository's pinned tools and installed dependencies:

```sh
make test-migration
make migration-assessment-example MIGRATION_ASSESSMENT_RUN=work/my-assessment
```

Use a fresh output directory. The example runs real original/replacement builds
and independent tests for both clients: the standalone text-statistics command
and RustBucket's HTTP service. It generates assessment/decision configurations,
a handoff, original/replacement check reports, original/candidate G1/G2 evidence,
and pending/checked task snapshots. The command client has six observations per
target; HTTP has 22, including five independent SQLite inspections per target.
The example's decision reasons apply only to these reviewed repository-authored
clients. They are not a policy for automatically acknowledging another project's
findings, nor independently maintained third-party application qualification.

## Discover a project before assessment

In the local 0.14.0 package use `rustbucket-assess discover PROJECT NEW_DIR`.
From a built checkout use these commands with an original source tree.

```sh
make migration-discover MIGRATION_PROJECT=/absolute/project MIGRATION_DISCOVERY=work/inventory-01
node -p "require('./work/inventory-01/report.json').report.inventory"
```

The sealed `rustbucket/discovery-v1` report suggests entries, sources,
manifests and text lockfiles for the assessment configuration. It requires
review and cannot authorize a build, handoff or cutover. Copy the reviewed
inventory fields into a configuration, set its project path and supply
the four project-specific checks described below. No scripts run. Discovery
does not infer test commands or approval from a package manifest.

The scan sorts JS/TS files (including tests), reads package main, module, bin
and nested export hints, and looks for corresponding TypeScript sources
under src. Zero or several candidates stay unresolved. When no hint exists
a unique conventional entry may be suggested. Check generated output,
workspace packages, declarations, ignored files and worker entries yourself.
Symlinks, dot-prefixed entries, binary bun.lockb and directories named
node_modules, dist, build, target, coverage, out and vendor are skipped
and listed. Other resources must be explicitly added. Limits include
10,000 visited entries, 500 paths per field and 1,000 inventory paths.
Choose a smaller component if these limits are exceeded. Use a fresh output
directory outside the project. A discovery report is advisory only.
Re-run discovery after source changes. The subsequent assessment hashes
all selected inputs and is the first auditable verification step.

## Assess another project

Copy and adapt the generated `command/assessment.json` or `http/assessment.json`.
Those examples contain actual host-specific compiler paths and output directories;
replace them with the intended project's commands and fresh destinations.

```sh
node dist/scripts/assess-migration.js assess /path/to/assessment.json work/assessment-001
```

`rustbucket/assessment-config-v1` has these required fields:

| Field | Meaning |
|---|---|
| `project` | Project directory relative to the configuration file |
| `entries` | Explicit JS/TS entry paths, also present in `sources` |
| `sources` | Project-relative source/resource paths; JS/TS files are parsed |
| `manifests` | Package JSON files whose dependency declarations and entry metadata are recorded |
| `locks` | Explicit lockfiles, hashed without claiming installed versions or vulnerability analysis |
| `checks` | Unique `id`, `stage` (`original` or `replacement`), `kind` (`build` or `test`), literal `command` argv, and input `sources` |
| `timeoutMs` | 10–600,000 ms per declared command |
| `maxBytes` | 1–1,048,576 combined stdout/stderr bytes per command |

Each stage requires at least one build and one test command. Original check inputs
are frozen with the assessed inventory, including original tests. Replacement
inputs may not exist yet; they are fingerprinted when its checks run. The selected
G1/G2 original target must inventory every assessed file. Do not list generated
build outputs as check inputs: changing an input during a check is a failure.
G1/G2 target inventories can separately include built artifacts.

Assessment is read-only except for its new output directory. It never executes
package scripts. Source/package data are untrusted evidence, not agent instructions.
The report includes file hashes, declared entries, import locations and resolution
categories, dependency declarations, package entry metadata and mandatory findings.
Comments and strings that merely resemble imports are not import edges.

The analyzer uses the already pinned Prettier 3.10.1 TypeScript parser through its
[documented parser interface](https://prettier.io/docs/plugins#parsers). The pinned
TypeScript 7 package does not expose the older `createSourceFile` API. Parser,
analyzer and supporting-verifier hashes are recorded; qualification tests cover
imports, re-exports, CommonJS, import-equals, type imports, dynamic imports, JSX,
worker/resource URLs and source locations. The 0.14.0 toolkit feeds this AST to the pinned
`@typescript-eslint/scope-manager` 8.79.0 for lexical value references.
The engine records the adapter hash and analyzer version and selected module
hashes. For older live evidence use the original installed verifier at its
original location. Reassess and review before using new handoffs.

Resolution is deliberately limited to recognized literal references in the supplied
inventory: exact relative paths, common JS-to-TS extensions and index files;
Node builtins; and declared package names. Ambiguous/missing paths, dynamic imports
and aliases remain findings. This does not execute bundler resolution, evaluate
package exports, infer entry points exhaustively, type-check a call graph or inspect
transitive/native dependency internals. The analyzer
distinguishes local names, parameters and shadowed globals. It keeps ambient
and type-only names visible at runtime use sites and recognizes simple const
aliases, named Node createRequire factories and worker imports. A resolved
binding does not determine an arbitrary value's behavior. Member calls,
reassignment, closures, injected parameters and indirect aliases may still
produce false positives or omissions. The coverage finding always remains. Actual build/test
commands remain required even when parsing succeeds.

All supplied JS/TS sources are scanned. Files without a recognized path from the
entries are flagged; separately declare worker/plugin entries rather than treating
unreached code as dead. Always-present coverage findings require a decision about
omissions, callbacks, object identity, side effects, environment and concurrency.
No automatic migration score, speedup prediction or crate compatibility promise
is produced.

## Decide and hand off

Assessment emits `decisions.template.json`, initially blocking every finding.
Review each item, retain `block` or choose `acknowledge`, and supply a concrete
reason. Replace template reasons and the boundary rationale. Choose `command`
or `http` and a project-relative G1/G2 configuration in `verification`.

```sh
node dist/scripts/assess-migration.js handoff work/assessment-001 /path/to/decisions.json work/handoff-001
```

The decision file references the exact assessment checksum. Missing, duplicate
or extra decisions are rejected. Acknowledgment records a supplied decision; it
is not proof of human review or proof that a risk has disappeared. A blocked
handoff may be retained for further work, but cannot execute build/test checks.
No implicit approval, source rewriting or upstream agent setup follows a handoff.

`HANDOFF.md` contains the scope, findings, decisions, declared checks, exact argv
forms for G1/G2 and instructions to preserve the original implementation, tests and
contract. The machine-readable report embeds the assessment and freezes the
verification contract, allowing only candidate configuration/code to evolve.
Modified generated instructions, changed original source/tests/lockfiles, or a
changed verifier contract invalidate the handoff. Create a separately reviewed
assessment/handoff when the original scope intentionally changes.

## Execute and resume

```sh
node dist/scripts/assess-migration.js verify work/handoff-001 original work/original-checks-001
# Run the handoff's G1/G2 record command, then implement the candidate separately.
node dist/scripts/assess-migration.js verify work/handoff-001 replacement work/replacement-checks-001
# Run the handoff's G1/G2 check command against the recorded original.
node dist/scripts/assess-migration.js status work/handoff-001 work/original-checks-001 work/replacement-checks-001 work/baseline-001 work/candidate-001 work/status-001
```

Use `-` for any missing check/baseline/candidate directory. Each `status` invocation
creates a new snapshot. Tasks are derived from evidence: decisions, original
build/test, replacement build/test, original baseline, and replacement comparison.
A developer or agent cannot advance tasks by editing their labels. A failed port
can be corrected, rebuilt and checked again against the same unchanged original;
keep the failed directories and pass the new evidence paths to the next status.

A successful command requires exit 0, no signal/process error and bounded output.
Reports retain raw stdout/stderr, actual exits, resolved command/executable and
input hashes. All stage inputs are rechecked, and the final target fingerprint
binds build/test evidence to the executable/source used by G1/G2. The replacement
must reference the selected original baseline. Missing evidence stays pending;
wrong, stale, incomplete or failed evidence blocks completion. Only all passing
tasks produce `checked`, meaning ready for adoption review, not deployed or proven
for every possible behavior.

Commands run literally in the project directory with PATH, C locale, UTC and
HOME/TMPDIR set to that directory, using the existing bounded process runner.
They are trusted commands, not an OS sandbox. Builds can write artifacts. Supply
needed environment explicitly through a literal `env` command or reviewed wrapper;
for example, rustup may require RUSTUP_HOME/CARGO_HOME and a selected compiler.
The real examples record those values. A wrapper's executable hash does not hash
every executable it may launch or capture every ambient filesystem dependency.
Use synthetic state and review commands before invoking `verify`.

## Audit and limits

```sh
node dist/scripts/assess-migration.js audit work/assessment-001
node dist/scripts/assess-migration.js audit work/handoff-001
node dist/scripts/assess-migration.js audit work/original-checks-001 work/handoff-001
node dist/scripts/assess-migration.js audit work/status-001
```

G3 audit is a **live freshness check**: it needs the same project/tool installation,
inputs, referenced evidence and runtime. It re-parses assessment evidence and
recomputes status. It is not G1/G2's portable offline audit. An accurately pending
or blocked task snapshot can be audited as such; that does not make it checked.
Checksums detect inconsistency, not authenticity or dishonest test commands.

CLI exit codes: 0 for successful creation/verification/audit or a checked status;
1 for errors, blocked handoffs/statuses or failed checks; 2 for pending status.
Existing output directories are never overwritten. Failed commands retain reports.
SIGINT/SIGTERM during an active command records failure and terminates owned work;
SIGKILL and escaped process groups remain outside that guarantee.

Limits include 500 paths per inventory list, 1,000 combined original inputs,
4 MiB per input/config, 16 MiB total UTF-8 source input, 200,000 traversed AST
objects, 4 MiB assessment evidence, 20 commands and an 8 MiB passing check-report
budget. A source parse error or missing/escaped file fails assessment rather than
being silently skipped. Source fingerprints are rechecked after assessment and
commands. Sequential checks and caller-supplied inventories cannot establish
complete behavior, race freedom, native ABI compatibility or power-loss durability.

For a checked HTTP boundary see [G4 adoption and rollback](migration-adoption-v1.md).
The [G5 qualification](migration-qualification-v1.md) applies this workflow to
JSON Server from a freshly installed tarball. Desktop UI conversion and Windows
process management are not implemented by G3.
