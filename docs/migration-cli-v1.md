# RustBucket CLI

Use Node 26.13.1 and npm 11.20.0. The private offline tarball contains
the five pinned JavaScript dependencies and their licenses. Native tooling
is optional for discovery and review. Install into a fresh tools directory,
outside the application, using the integrity-checked package.

```sh
npm install --prefix ./tools --offline --ignore-scripts --no-audit --no-fund ./rustbucket-migration-0.16.0-offline.tgz
export PATH="$PWD/tools/node_modules/.bin:$PATH"
rustbucket doctor
rustbucket --help
```

Compare the SHA-256 digest to the trusted delivery record before installing.
The regular archive is smaller and needs cached dependencies or registry
access. Neither archive installs Rust, builds an addon or starts capture.
Rust builds still need the pinned toolchain, linker and crate dependencies.
Run `rustbucket doctor --native` in a trusted environment to check Rust and
Cargo versions. Qualification recipes have their own additional prerequisites.

## Assess a large project

With the installed 0.16.0 CLI, run the following outside your project.

```sh
rustbucket scope /absolute/path/to/project scopes > scope-result.json
rustbucket scope audit scopes "$(node -p 'require("./scope-result.json").pin')"
```

Open `scopes/review.md` to see dependencies, test paths and which components
need explicit checks. The [large-project guide](migration-repository-v1.md) explains
coverage, limits and review steps. No project scripts run during assessment.

## Plan migration waves

Use the reviewed scope pin to generate dependency order, candidate priorities,
affected checks and reverse rollback steps. These commands run no project code.

```sh
rustbucket sequence scopes "$(node -p 'require("./scope-result.json").pin')" plan > sequence-result.json
rustbucket sequence audit plan "$(node -p 'require("./sequence-result.json").pin')"
```

Read `plan/review.md` and follow the [sequence guide](migration-sequence-v1.md)
for an opt-in rehearsal with verified Rust bindings in a disposable copy.

## Start with a project

From a separate working directory with an existing parent for each output,
run the following on an original JS or TypeScript component.

```sh
rustbucket init /absolute/path/to/project onboarding > init.json
pin=$(node -p 'require("./init.json").pin')
```

Review onboarding/README.md and project.json. Keep the pin independently.
Inspect assessment.json before generating a plan. Confirm entry points,
build and test argument arrays, timeout and file inputs for the original
and replacement stages. The draft assumes an in-place replacement with
the same upstream scripts. Add native inputs to replacement checks.
No project code runs during init, plan or assessment audit.

```sh
rustbucket plan onboarding "$pin" assessment
rustbucket assess audit assessment
```

Review assessment/review.md and the complete report.json. Findings begin
blocked in decisions.template.json. Continue with the
[assessment and handoff guide](migration-assessment-v1.md). Never commit
unreviewed reports containing project paths, dependency data or source
metadata. Use fresh output directories. Keep them outside the project.

## Configuration limits

The inventory skips hidden, generated and linked paths under the existing
discovery rules. It supports at most 500 sources, 1,000 total selected paths,
4 MiB per input and 16 MiB total. Choose a narrower package for a larger
project. Missing package scripts, a conflicting package manager, multiple
manifests or absent root lockfile can leave empty check commands. Fill these
in explicitly. Common split dist/cjs and dist/esm paths are mapped to src
only if a single source matches. Confirm all hints and skipped paths.

Project and inventory edits require a new init. For other resources or
nonstandard originals, write an explicit assessment configuration and use
`rustbucket assess assess CONFIG OUT`. The starter detects a subset of
supported exported patterns in TypeScript files up to 2 MiB. Inspect
uninspected paths manually. A match does not establish a safe or profitable port.

## Compare migration evidence

```sh
rustbucket report EVIDENCE WORKFLOW_PIN > review.md
rustbucket report EVIDENCE WORKFLOW_PIN --costs CAPTURE CAPTURE_PIN COSTS COST_PIN --json > review.json
```

Use the evidence.json file and separately retained receipt pin from
[qualification](migration-strategy-v1.md). The optional flags take a sealed
capture.json and reviewed cost inputs from the [economics workflow](migration-economics-v1.md).
Replay checks the training choice, held-out comparisons and restoration.
Cost recommendations are recomputed at report time, including window expiry.
Without costs the report keeps the original. Output is a review summary.
Independent persistence verification and operator approval remain necessary.

## Compatibility

All ten standalone commands remain installed. Replace the hyphen after
rustbucket with a space to use the unified entry point, for example
`rustbucket implement inspect PROJECT FILE` or
`rustbucket opportunities scan PROJECT OUT`. Use `rustbucket help GROUP`
for arguments. `rustbucket qualify OUT` runs the full JSON Server integration.
`rustbucket implement qualify ADAPTER WORKSPACE OUT` runs a trusted CLI
adapter on disposable copies. Both execute application code.
