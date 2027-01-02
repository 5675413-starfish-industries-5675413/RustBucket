# RustBucket migration toolkit 0.16.0

This local npm tarball provides versioned command and HTTP verification, assessment,
incremental HTTP adoption, typed bindings and a reproducible JSON Server qualification. It ships
the Rust source for the example. No native binary or install hook is included.

## Assess a large project

With the installed 0.16.0 CLI, run the following outside your project.

```sh
rustbucket scope /absolute/path/to/project scopes > scope-result.json
rustbucket scope audit scopes "$(node -p 'require("./scope-result.json").pin')"
```

Open `scopes/review.md` to see dependencies, test paths and which components
need explicit checks. The [large-project guide](docs/migration-repository-v1.md) explains
coverage, limits and review steps. No project scripts run during assessment.

## Plan migration waves

Use the reviewed scope pin to generate dependency order, candidate priorities,
affected checks and reverse rollback steps. These commands run no project code.

```sh
rustbucket sequence scopes "$(node -p 'require("./scope-result.json").pin')" plan > sequence-result.json
rustbucket sequence audit plan "$(node -p 'require("./sequence-result.json").pin')"
```

Read `plan/review.md` and follow the [sequence guide](docs/migration-sequence-v1.md)
for an opt-in rehearsal with verified Rust bindings in a disposable copy.

## Start with your project

Use Node 26.13.1 and npm 11.20.0 in a new directory outside your app.
Check the [CLI guide](docs/migration-cli-v1.md) for prerequisites and the
[assessment guide](docs/migration-assessment-v1.md) for handoff steps.

```sh
npm install --prefix ./tools --offline --ignore-scripts --no-audit --no-fund ./rustbucket-migration-0.16.0-offline.tgz
export PATH="$PWD/tools/node_modules/.bin:$PATH"
rustbucket doctor
rustbucket init /absolute/path/to/project onboarding > init.json
```

Open `onboarding/README.md` and review the proposed checks in
`onboarding/assessment.json`. No project scripts have run. Then generate
an assessment and review the findings in `assessment/review.md`.

```sh
rustbucket plan onboarding "$(node -p 'require("./init.json").pin')" assessment
rustbucket assess audit assessment
```

## Run the JSON Server example

Use Node 26.13.1 and npm 11.20.0 on macOS arm64 or Linux x64. In a new consumer
directory, install the local tarball. The qualification also uses pnpm 10.28.0,
rustup with Rust 1.100.0, a native linker, curl, tar and network access.

```sh
npm init -y
npm install --ignore-scripts /absolute/path/rustbucket-migration-0.16.0.tgz pnpm@10.28.0
export PATH="$PWD/node_modules/.bin:$PATH"
rustbucket-qualify evidence
rustbucket-assess discover evidence/app inventory
rustbucket-assess audit evidence/checked
rustbucket-http audit evidence/candidate
rustbucket-adopt posts evidence/checked evidence/live
```

Review `inventory/report.json` for suggested entries, unresolved package hints and skipped directories. The installed demo includes generated files. For a real migration, point discovery at the original project.

Use `status`, `enable`, `disable` and `quit` on stdin. Always use a fresh
qualification directory. Keep the installation and its generated application in
place for live audits. Use only trusted inputs and isolated state.

For a pure synchronous component, follow the [typed binding guide](docs/migration-binding-v1.md).
Run `rustbucket-bind describe CONTRACT.ts` to preview the model. Provide the
Rust logic, generate a new project and build it explicitly before enabling it.

Use the [native packaging guide](docs/migration-native-v1.md) for
`rustbucket-bind pack` and `rustbucket-bind verify`. Install a matching pair
of local archives on a consumer without compiling Rust there.

The v1 formats are documented in [command checks](docs/migration-toolkit-v1.md),
[HTTP checks](docs/migration-http-v1.md), [assessment](docs/migration-assessment-v1.md),
[adoption](docs/migration-adoption-v1.md) and [qualification](docs/migration-qualification-v1.md).
Replace the docs' checkout commands `node dist/scripts/migrate.js`,
`node dist/scripts/migrate-http.js`, `node dist/scripts/assess-migration.js` and
`node dist/scripts/adopt-migration.js` with `rustbucket-command`, `rustbucket-http`,
`rustbucket-assess` and `rustbucket-adopt`, respectively. The example migrates
one application's filter and leaves its HTTP and persistence stack in Node.
The package is private and intended for local installation.

Use the [decision guide](docs/migration-decision-v1.md) for synchronous,
side-effect-free components. Run `rustbucket-decide run PLAN.json NEW_DIRECTORY`
and retain its printed index hash separately. The offline command
`rustbucket-decide audit DIRECTORY INDEX_SHA256` checks the recorded evidence.

Use the [opportunity guide](docs/migration-opportunity-v1.md) to find candidate
functions. Start with `rustbucket-opportunities scan PROJECT NEW_DIRECTORY`.
Only profile a trusted workload. Keep the profile and benchmark pins separate
from their respective evidence directories.

Run a trusted migration recipe with
`rustbucket-migrate run RECIPE_DIRECTORY DISPOSABLE_APP NEW_DIRECTORY`.
The [workflow guide](docs/migration-orchestration-v1.md) includes setup for
the packaged TypeDoc recipe. The command executes local project code and
builds a native library. Keep the printed pin separately and use
`rustbucket-migrate audit NEW_DIRECTORY/evidence PIN` for offline verification.

Use [rustbucket-implement](docs/migration-implementation-v1.md) for a
supported single-string replacement. It generates a Rust component,
differential tests and forward and reverse patches. The runner requires a
verified build before patching. Activation is an explicit preload.

Run `rustbucket-implement inspect APP FILE` for collection pipelines and
supported scoring loops. The [batch guide](docs/migration-batch-v1.md)
covers automatic grouping, lazy loading, explicit controls and rollback.

Use the [measured activation guide](docs/migration-adaptive-v1.md) to calibrate a generated route and audit its threshold before opting in.

Use [workload launch plans](docs/migration-workload-v1.md) to keep the original command for unqualified work or test recent batches under a measured threshold.

Run [unified qualification](docs/migration-strategy-v1.md) to compare original, optimized JS and Rust strategies on separate training and validation jobs.

Use [opt-in capture and migration economics](docs/migration-economics-v1.md) to check workload coverage, controlled-host readings and cost recovery before a pilot.
