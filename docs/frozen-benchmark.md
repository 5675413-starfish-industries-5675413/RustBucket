# Frozen A/B reproduction from maintenance versions

`make run-rust` builds the current maintenance service. Historical A/B evidence
belongs to A `041d5eaed0c1330e7dcde175afb576dc90ef49f0` and B
`8d3aa36d30137a3dde5ec7de3c352c96a36438ed`, not that maintenance build.

The new entrypoint creates a separate local clone at comparison delivery commit
`a9fe4b08215db3b34df6fa135993efa65f9d403b`. That commit contains both frozen service
sources and the verified guarded campaign/reporting tools. It is intentionally
fixed, not selected from the moving main branch. No source overlay is applied.

```sh
make bench-frozen-prepare
make bench-frozen-setup
make bench-frozen-build
make bench-frozen-smoke VARIANT=typescript RUN_ID=unique-ts-001 PAIR=p0001
make bench-frozen-smoke VARIANT=rust RUN_ID=unique-rust-001 PAIR=p0001
make bench-frozen-plan CAMPAIGN_ID=unique-campaign
# Explicitly start a full campaign only on a qualified host with time available:
make bench-frozen-ab CAMPAIGN_ID=unique-campaign
```

All targets accept `FROZEN_DIR=/absolute/path/to/new-comparison-clone`; default
`work/frozen-comparison-v1`. Prepare creates missing directories, or verifies an
existing clone without resetting it. Setup runs npm ci, locked Cargo fetch and
installs pinned Python requirements into the clone's own virtual environment.
Use the project-pinned Node/Rust/k6 tools on PATH. No dependency/build directories
are copied or symlinked from the maintenance checkout. The clone's push URL is
disabled. No Git worktree or branch switch is made in the active repository.

Before every action, the wrapper verifies the exact comparison commit, both tag
commits and a clean tracked/untracked source tree. Ignored build/work/results
files are allowed. A dirty checkout, changed tag, missing dependency, compiler
failure, binary-hash mismatch or failed trial propagates failure. The wrapper
never resets or repairs modified source, changes thresholds or substitutes a
maintenance executable. Failed trial directories remain available under the
original runner's retention rules.

Build invokes the original `verify_frozen` for both services. That function
builds production code and checks the immutable tag's source/output hashes; it
also records the actual TypeScript SQLite native-module hash. Successful build
records are newly named `work/frozen-build-*.json` inside the clone. Every smoke
or campaign trial independently runs the original checks again and retains its
own complete manifest, source/binary hashes and persisted-row verification.

The original hashes are specific to the verified Mac toolchain/build. A new host
may fail them; that is deliberate, not a reason to bypass checks. Controlled Linux
measurement still requires a prepared host, reviewed new build provenance and a
precommitted protocol. Linux correctness CI does not establish those conditions.
Historical dependencies remain historical and may carry audit warnings. They are
used only for local reproduction, not deployment or the maintained service.

Results are in `FROZEN_DIR/results/raw`; report from the clone, for example:

```sh
cd work/frozen-comparison-v1
make report RUNS='results/raw/unique-ts-001 results/raw/unique-rust-001'
```

A full campaign is not started by prepare/setup/build/plan. Smoke runs are short,
non-publishable checks. This change introduces no new performance conclusion and
does not relabel the original Mac campaign or claim that the guarded full plan
was executed end to end. Existing `bench-ab` behavior is unchanged.
