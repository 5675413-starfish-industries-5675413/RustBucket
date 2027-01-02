.PHONY: doctor build-harness build-ts run-ts test-harness test-contract test-ts test-recovery check-spec verify
NODE ?= node
doctor:
	python3 scripts/check-env.py
distribution/node_modules/.package-lock.json: distribution/package.json distribution/package-lock.json
	npm ci --prefix distribution --ignore-scripts --no-audit --no-fund
build-harness: distribution/node_modules/.package-lock.json
	npm run build
build-ts:
	npm run build:ts
run-ts: build-ts
	$(NODE) services/typescript/dist/main.js
test-harness: build-harness
	npm run test:harness
check-spec: build-harness
	npm run spec:check
	python3 scripts/check-schema.py
test-contract: build-harness build-ts build-rust build-rust-test
	RUSTBUCKET_TARGET=typescript RUSTBUCKET_BINARY=services/typescript/dist/main.js RUSTBUCKET_TEST_BINARY=dist/tests/service/test-main.js npm run test:contract
	RUSTBUCKET_TARGET=rust RUSTBUCKET_BINARY=target/release/rustbucket RUSTBUCKET_TEST_BINARY=target/test-hooks/debug/rustbucket npm run test:contract
test-recovery: build-harness build-ts build-rust build-rust-test
	RUSTBUCKET_TARGET=typescript RUSTBUCKET_BINARY=services/typescript/dist/main.js RUSTBUCKET_TEST_BINARY=dist/tests/service/test-main.js $(NODE) --test dist/tests/contract/failure.test.js
	RUSTBUCKET_TARGET=rust RUSTBUCKET_BINARY=target/release/rustbucket RUSTBUCKET_TEST_BINARY=target/test-hooks/debug/rustbucket $(NODE) --test dist/tests/contract/failure.test.js
test-ts: build-harness build-ts
	npm run test:unit
	RUSTBUCKET_TARGET=typescript RUSTBUCKET_TEST_BINARY=dist/tests/service/test-main.js npm run test:contract
verify: check-spec test-harness test-ts verify-rust
	npm run check
	npm run lint
	npm run format:check
	git diff --check

.PHONY: test-bench bench-smoke bench-ts bench-pilot bench-ab report
RUN_ID ?= local-smoke
PROFILE ?= write-small
PAIR ?= p0001
PYTHON_BENCH ?= .venv/bin/python
CAMPAIGN_ID ?= local-pilot
TRIAL_PAIRS ?= 2
PILOT_FLAGS ?= --smoke
test-bench:
	$(PYTHON_BENCH) bench/runner/test_runner.py
	$(PYTHON_BENCH) bench/report/test_pair.py
	$(PYTHON_BENCH) bench/report/test_recovery.py
	$(PYTHON_BENCH) bench/report/test_capacity.py
bench-smoke:
	$(PYTHON_BENCH) bench/runner/run.py --smoke --profile $(PROFILE) --run-id $(RUN_ID) --pair $(PAIR)
bench-ts:
	$(PYTHON_BENCH) bench/runner/run.py --profile $(PROFILE) --run-id $(RUN_ID) --pair $(PAIR)
bench-pilot:
	$(PYTHON_BENCH) bench/runner/pilot.py --campaign-id $(CAMPAIGN_ID) --profile $(PROFILE) --pairs $(TRIAL_PAIRS) $(PILOT_FLAGS)
bench-ab:
	$(PYTHON_BENCH) bench/runner/campaign.py --campaign-id $(CAMPAIGN_ID)
report:
	$(PYTHON_BENCH) bench/report/summarize.py $(RUNS)

.PHONY: build-rust build-rust-test run-rust test-rust test-interop verify-rust
build-rust:
	cargo build --locked --release
build-rust-test:
	cargo build --locked --features fault-injection --target-dir target/test-hooks
run-rust: build-rust
	./target/release/rustbucket
test-rust: build-harness build-rust build-rust-test
	cargo test --locked
	RUSTBUCKET_TARGET=rust RUSTBUCKET_BINARY=target/release/rustbucket RUSTBUCKET_TEST_BINARY=target/test-hooks/debug/rustbucket npm run test:contract
test-interop: build-harness build-ts build-rust
	$(NODE) --test dist/tests/interop/*.test.js
verify-rust: test-rust test-interop
	cargo fmt --all --check
	cargo clippy --locked --all-targets --all-features -- -D warnings
	git diff --check

.PHONY: test-report demo
test-report:
	$(PYTHON_BENCH) -m unittest discover -s tests/report -v
demo: build-ts build-rust
	python3 scripts/demo.py

.PHONY: report-campaign
RAW_ROOT ?= results/raw
REPORT_DIR ?= work/completed-campaign-report
report-campaign:
	$(PYTHON_BENCH) scripts/reproduce-campaign-report.py --raw-root $(RAW_ROOT) --output $(REPORT_DIR)

.PHONY: test-maintenance bench-frozen-prepare bench-frozen-setup bench-frozen-build bench-frozen-smoke bench-frozen-plan bench-frozen-ab
FROZEN_DIR ?= work/frozen-comparison-v1
VARIANT ?= typescript
test-maintenance:
	python3 -m unittest discover -s tests/maintenance -v
verify: test-maintenance
bench-frozen-prepare:
	python3 scripts/frozen-benchmark.py prepare --checkout "$(FROZEN_DIR)"
bench-frozen-setup:
	python3 scripts/frozen-benchmark.py setup --checkout "$(FROZEN_DIR)"
bench-frozen-build:
	python3 scripts/frozen-benchmark.py build --checkout "$(FROZEN_DIR)"
bench-frozen-smoke:
	python3 scripts/frozen-benchmark.py smoke --checkout "$(FROZEN_DIR)" --variant "$(VARIANT)" --profile "$(PROFILE)" --run-id "$(RUN_ID)" --pair "$(PAIR)"
bench-frozen-plan:
	python3 scripts/frozen-benchmark.py plan --checkout "$(FROZEN_DIR)" --campaign-id "$(CAMPAIGN_ID)"
bench-frozen-ab:
	python3 scripts/frozen-benchmark.py campaign --checkout "$(FROZEN_DIR)" --campaign-id "$(CAMPAIGN_ID)"

.PHONY: test-verification test-differential test-gates audit-verification
test-verification: build-harness
	$(NODE) --test dist/tests/verification/*.test.js
test-differential: build-harness build-ts build-rust
	$(NODE) dist/scripts/verify-differential.js
test-gates: build-harness build-ts
	$(NODE) dist/scripts/verify-gates.js
audit-verification: build-harness
	$(NODE) dist/scripts/audit-verification.js "$(REPORT)"
verify: test-verification test-differential test-gates

.PHONY: test-migration migration-example
test-migration: build-harness
	$(NODE) --test dist/tests/migration/*.test.js
	npx prettier --check "examples/migration/**/*.ts" "examples/migration/**/*.json"
	npx prettier --check "examples/migration/**/*.mjs"
	rustfmt --edition 2024 --check examples/migration/text-stats/candidate.rs
verify: test-migration
MIGRATION_RUN ?= work/migration-example
migration-example: build-harness
	mkdir -p work
	rustc --edition 2024 -D warnings -O examples/migration/text-stats/candidate.rs -o work/migration-text-stats
	$(NODE) dist/scripts/migrate.js record examples/migration/text-stats/migration.json "$(MIGRATION_RUN)/baseline"
	$(NODE) dist/scripts/migrate.js check examples/migration/text-stats/migration.json "$(MIGRATION_RUN)/baseline" "$(MIGRATION_RUN)/candidate"
	$(NODE) dist/scripts/migrate.js audit "$(MIGRATION_RUN)/candidate"

.PHONY: migration-http-example
MIGRATION_HTTP_RUN ?= work/migration-http-example
migration-http-example: build-harness build-ts build-rust
	$(NODE) dist/scripts/migrate-http.js record examples/migration/rustbucket/migration.json "$(MIGRATION_HTTP_RUN)/baseline"
	$(NODE) dist/scripts/migrate-http.js check examples/migration/rustbucket/migration.json "$(MIGRATION_HTTP_RUN)/baseline" "$(MIGRATION_HTTP_RUN)/candidate"
	$(NODE) dist/scripts/migrate-http.js audit "$(MIGRATION_HTTP_RUN)/candidate"

.PHONY: migration-assessment-example
MIGRATION_ASSESSMENT_RUN ?= work/migration-assessment-example
migration-assessment-example: build-harness build-ts build-rust
	$(NODE) dist/scripts/assessment-example.js "$(MIGRATION_ASSESSMENT_RUN)"

.PHONY: migration-adoption-example
MIGRATION_ADOPTION_RUN ?= work/migration-adoption-example
migration-adoption-example: migration-assessment-example
	python3 scripts/adoption-example.py "$(MIGRATION_ASSESSMENT_RUN)/http/status-checked" "$(MIGRATION_ADOPTION_RUN)"

.PHONY: migration-pack migration-qualification
MIGRATION_PACKAGE ?= work/migration-package
migration-pack: build-harness
	$(NODE) distribution/pack.mjs "$(MIGRATION_PACKAGE)"
migration-qualification: migration-pack
	$(NODE) distribution/verify.mjs "$(MIGRATION_PACKAGE)"

.PHONY: migration-profile migration-profile-audit test-migration-performance
MIGRATION_PROFILE ?= work/migration-profile
migration-profile:
	$(NODE) qualification/performance/run.mjs profile "$(MIGRATION_CONSUMER)" "$(MIGRATION_PROFILE)"
migration-profile-audit:
	$(NODE) qualification/performance/run.mjs audit "$(MIGRATION_PROFILE)"
test-migration-performance:
	$(NODE) --test qualification/performance/*.test.mjs
	npx prettier --check "qualification/performance/**/*.{mjs,ts}"
	rustfmt --edition 2024 --check qualification/performance/filter/lib.rs
verify: test-migration-performance

.PHONY: migration-compare
migration-compare: build-harness
	$(NODE) qualification/performance/run.mjs compare "$(MIGRATION_CONSUMER)" "$(MIGRATION_PROFILE)"

.PHONY: migration-discover test-migration-scope
MIGRATION_DISCOVERY ?= work/migration-discovery
migration-discover: build-harness
	$(NODE) dist/scripts/assess-migration.js discover "$(MIGRATION_PROJECT)" "$(MIGRATION_DISCOVERY)"
test-migration-scope: build-harness
	cargo fmt --manifest-path qualification/scope/Cargo.toml --check
	cargo clippy --locked --manifest-path qualification/scope/Cargo.toml -- -D warnings
	cargo build --locked --manifest-path qualification/scope/Cargo.toml
	$(NODE) qualification/scope/check.mjs qualification/scope/target/debug/rustbucket-scope-check
	npx prettier --check qualification/scope/check.mjs distribution/scope.ts

.PHONY: migration-binding-example
MIGRATION_BINDING ?= work/migration-binding
migration-binding-example: build-harness
	npx prettier --check distribution/bind.ts "distribution/binding/*.mjs" examples/migration/binding/consumer.mts qualification/binding.mjs qualification/native*.mjs distribution/native.mjs
	rustfmt --edition 2024 --check examples/migration/binding/component.rs
	$(NODE) --input-type=module -e 'import {verifyBinding} from "./qualification/binding.mjs"; console.log(JSON.stringify(verifyBinding(process.argv[1])))' "$(MIGRATION_BINDING)"
	cargo fmt --manifest-path "$(MIGRATION_BINDING)/generated/Cargo.toml" --check
	cargo clippy --manifest-path "$(MIGRATION_BINDING)/generated/Cargo.toml" --offline --locked -- -D warnings

.PHONY: migration-electron
MIGRATION_ELECTRON ?= work/migration-electron
migration-electron: build-harness
	npx prettier --check "qualification/electron/*.{mjs,ts}"
	rustfmt --edition 2024 --check qualification/electron/component.rs
	$(NODE) qualification/electron/run.mjs "$(MIGRATION_ELECTRON)"
	$(NODE) qualification/electron/audit.mjs "$(MIGRATION_ELECTRON)"
	MIGRATION_ELECTRON="$(MIGRATION_ELECTRON)" $(NODE) --test qualification/electron/audit.test.mjs

.PHONY: migration-electron-audit
migration-electron-audit:
	$(NODE) qualification/electron/audit.mjs "$(MIGRATION_ELECTRON)"
	MIGRATION_ELECTRON="$(MIGRATION_ELECTRON)" $(NODE) --test qualification/electron/audit.test.mjs

.PHONY: test-electron-performance migration-electron-profile migration-electron-profile-audit
MIGRATION_ELECTRON_PROFILE ?= work/electron-profile
ELECTRON_PROFILE_DIR := qualification/electron/performance
verify: test-electron-performance
test-electron-performance:
	npx prettier --check "qualification/electron/performance/*.{ts,mjs,json}"
	$(NODE) --test $(ELECTRON_PROFILE_DIR)/protocol.test.mjs

migration-electron-profile: test-electron-performance migration-electron-audit
	mkdir "$(MIGRATION_ELECTRON_PROFILE)"
	$(NODE) $(ELECTRON_PROFILE_DIR)/build.mjs "$(MIGRATION_ELECTRON)" "$(MIGRATION_ELECTRON_PROFILE)/build"
	$(NODE) $(ELECTRON_PROFILE_DIR)/media.mjs "$(MIGRATION_ELECTRON)" "$(MIGRATION_ELECTRON_PROFILE)/media"
	$(NODE) $(ELECTRON_PROFILE_DIR)/run.mjs pilot "$(MIGRATION_ELECTRON_PROFILE)/pilot" "$(MIGRATION_ELECTRON_PROFILE)/build" "$(MIGRATION_ELECTRON_PROFILE)/media"
	$(NODE) $(ELECTRON_PROFILE_DIR)/run.mjs collect "$(MIGRATION_ELECTRON_PROFILE)/adoption" "$(MIGRATION_ELECTRON_PROFILE)/build" "$(MIGRATION_ELECTRON_PROFILE)/media"
	$(MAKE) migration-electron-profile-audit MIGRATION_ELECTRON_PROFILE="$(MIGRATION_ELECTRON_PROFILE)"

migration-electron-profile-audit:
	$(NODE) $(ELECTRON_PROFILE_DIR)/run.mjs audit "$(MIGRATION_ELECTRON_PROFILE)/adoption"
	python3 $(ELECTRON_PROFILE_DIR)/crosscheck.py "$(MIGRATION_ELECTRON_PROFILE)/adoption"
	MIGRATION_ELECTRON_PROFILE="$(MIGRATION_ELECTRON_PROFILE)" $(NODE) --test $(ELECTRON_PROFILE_DIR)/audit.test.mjs

.PHONY: test-migration-decision migration-decision migration-decision-audit migration-decision-example
verify: test-migration-decision
MIGRATION_DECISION ?= work/migration-decision
MIGRATION_DECISION_CLI := distribution/decision/cli.mjs
test-migration-decision:
	npx prettier --check "distribution/decision/*.mjs" "qualification/decision/*.mjs" "examples/migration/decision/*.mjs"
	$(NODE) --test qualification/decision/*.test.mjs

migration-decision:
	$(NODE) $(MIGRATION_DECISION_CLI) run "$(MIGRATION_DECISION_PLAN)" "$(MIGRATION_DECISION)"

migration-decision-audit:
	$(NODE) $(MIGRATION_DECISION_CLI) audit "$(MIGRATION_DECISION)" "$(MIGRATION_DECISION_PIN)"

migration-decision-example: migration-binding-example
	$(NODE) examples/migration/decision/setup.mjs "$(MIGRATION_BINDING)"
	$(NODE) $(MIGRATION_DECISION_CLI) run "$(MIGRATION_BINDING)/plan.json" "$(MIGRATION_DECISION)"

.PHONY: test-migration-opportunity migration-opportunity-scan migration-opportunity-profile migration-opportunity-audit migration-opportunity-bench migration-opportunity-example
verify: test-migration-opportunity
OPPORTUNITY_CLI := distribution/opportunity/cli.mjs
MIGRATION_OPPORTUNITY ?= work/opportunities
test-migration-opportunity: build-harness
	npx prettier --check "distribution/opportunity/*.{ts,mjs}" "qualification/opportunity/*.mjs" "examples/migration/opportunity/*.mjs"
	rustfmt --edition 2024 --check distribution/opportunity/probe.rs
	$(NODE) --test qualification/opportunity/*.test.mjs

migration-opportunity-scan: build-harness
	$(NODE) $(OPPORTUNITY_CLI) scan "$(MIGRATION_PROJECT)" "$(MIGRATION_OPPORTUNITY)"

migration-opportunity-profile: build-harness
	$(NODE) $(OPPORTUNITY_CLI) profile "$(MIGRATION_WORKLOAD)" "$(MIGRATION_OPPORTUNITY)" $(if $(MIGRATION_CALIBRATION),"$(MIGRATION_CALIBRATION)")

migration-opportunity-audit: build-harness
	$(NODE) $(OPPORTUNITY_CLI) audit "$(MIGRATION_OPPORTUNITY)" "$(MIGRATION_PROFILE_PIN)"

migration-opportunity-bench: build-harness
	$(NODE) $(OPPORTUNITY_CLI) bench "$(MIGRATION_OPPORTUNITY)" "$(MIGRATION_PROFILE_PIN)" "$(MIGRATION_CANDIDATE)" "$(MIGRATION_PROJECT)" "$(MIGRATION_DECISION)"

migration-opportunity-example: migration-binding-example
	$(NODE) examples/migration/decision/setup.mjs "$(MIGRATION_BINDING)"
	mkdir "$(MIGRATION_OPPORTUNITY)"
	$(NODE) $(OPPORTUNITY_CLI) calibrate "$(MIGRATION_OPPORTUNITY)/calibration"
	$(NODE) qualification/opportunity/verify.mjs readings "$(MIGRATION_BINDING)" "$(MIGRATION_OPPORTUNITY)/calibration" "$(MIGRATION_OPPORTUNITY)/readings"

.PHONY: test-migration-orchestration migration-orchestrate migration-orchestration-audit
verify: test-migration-orchestration
MIGRATION_JOURNEY ?= work/journey
MIGRATION_RECIPE ?= qualification/typedoc
test-migration-orchestration: build-harness
	npx prettier --check "distribution/orchestrat*.mjs" "qualification/typedoc/*.{ts,mjs,json}"
	rustfmt --edition 2024 --check qualification/typedoc/component.rs
	$(NODE) --test qualification/typedoc/*.test.mjs

migration-orchestrate: build-harness
	$(NODE) distribution/orchestrate.mjs run "$(MIGRATION_RECIPE)" "$(MIGRATION_PROJECT)" "$(MIGRATION_JOURNEY)"

migration-orchestration-audit: build-harness
	$(NODE) distribution/orchestrate.mjs audit "$(MIGRATION_JOURNEY)/evidence" "$(MIGRATION_JOURNEY_PIN)"

.PHONY: test-migration-implementation migration-implementation-study
verify: test-migration-implementation
test-migration-implementation: build-harness
	npx prettier --check "distribution/implement/*.mjs" "qualification/implementation/*.mjs"
	$(NODE) --test qualification/implementation/*.test.mjs

migration-implementation-study: build-harness
	$(NODE) qualification/implementation/prepare.mjs "$(MIGRATION_PROJECT)" "$(MIGRATION_JOURNEY)"
	$(NODE) qualification/implementation/study.mjs run "$(MIGRATION_PROJECT)" "$(MIGRATION_JOURNEY)"

.PHONY: test-migration-batch migration-batch-study
verify: test-migration-batch
test-migration-batch: build-harness
	npx prettier --check "qualification/batch/*.{ts,mjs}"
	$(NODE) --test qualification/batch/*.test.mjs

migration-batch-study: build-harness
	$(NODE) qualification/batch/prepare.mjs "$(MIGRATION_PROJECT)" "$(MIGRATION_JOURNEY)"
	$(NODE) qualification/batch/study.mjs run "$(MIGRATION_PROJECT)" "$(MIGRATION_JOURNEY)"

.PHONY: test-migration-adaptive
verify: test-migration-adaptive
test-migration-adaptive: build-harness
	npx prettier --check "qualification/adaptive/*.{mjs,cjs}"
	$(NODE) --test qualification/adaptive/*.test.mjs

.PHONY: test-migration-workload
verify: test-migration-workload
test-migration-workload: build-harness
	npx prettier --check "qualification/workload/*.mjs"
	$(NODE) --test qualification/workload/*.test.mjs

.PHONY: test-migration-strategy
verify: test-migration-strategy
test-migration-strategy: build-harness
	npx prettier --check "qualification/strategy/*.mjs" "examples/migration/strategy/*.mjs"
	$(NODE) --test qualification/strategy/*.test.mjs

.PHONY: test-migration-economics
verify: test-migration-economics
test-migration-economics: build-harness
	npx prettier --check "qualification/economics/*.mjs" "examples/migration/economics/*.json"
	$(NODE) --test qualification/economics/*.test.mjs

.PHONY: test-migration-cli migration-release
verify: test-migration-cli
test-migration-cli: build-harness
	npx prettier --check "distribution/cli/*.mjs" "qualification/cli/*.mjs" distribution/offline.mjs
	$(NODE) --test qualification/cli/*.test.mjs

migration-release: migration-qualification
	$(NODE) distribution/offline.mjs "$(MIGRATION_PACKAGE)"
	$(NODE) qualification/cli/offline.mjs "$(MIGRATION_PACKAGE)" --native-sequence

.PHONY: test-migration-production migration-production-preflight
verify: test-migration-production
test-migration-production: build-harness
	bash -n qualification/production/linux-setup.sh
	bash -n qualification/production/replay.sh
	python3 -m py_compile qualification/production/audit.py
	npx prettier --check "qualification/production/*.mjs" "qualification/production/workloads.json"
	$(NODE) --test qualification/production/*.test.mjs
migration-production-preflight:
	$(NODE) qualification/production/host.mjs

MIGRATION_PILOT ?= work/migration-pilot
.PHONY: test-migration-pilot migration-pilot
verify: test-migration-pilot
test-migration-pilot:
	python3 -m py_compile qualification/pilot/pack.py qualification/pilot/check.py
	python3 qualification/pilot/test_pack.py
	npx prettier --check "qualification/pilot/*.mjs"
	$(NODE) --test qualification/pilot/*.test.mjs

# Reuse the verified migration-release directory. Never overwrite a previous pilot.
migration-pilot:
	python3 qualification/pilot/pack.py "$(MIGRATION_PACKAGE)" "$(MIGRATION_PILOT)"
	python3 qualification/pilot/check.py "$(MIGRATION_PILOT)"

MIGRATION_SCOPES ?= work/migration-scopes
.PHONY: migration-scope migration-scope-audit
migration-scope: build-harness
	@test -n "$(MIGRATION_PROJECT)" || { echo 'Set MIGRATION_PROJECT to the project root'; exit 1; }
	$(NODE) distribution/cli/main.mjs scope "$(MIGRATION_PROJECT)" "$(MIGRATION_SCOPES)"

migration-scope-audit: build-harness
	@test -n "$(MIGRATION_PROJECT)" -a -n "$(MIGRATION_SCOPE_PIN)" || { echo 'Set MIGRATION_PROJECT and MIGRATION_SCOPE_PIN'; exit 1; }
	$(NODE) distribution/cli/main.mjs scope audit "$(MIGRATION_SCOPES)" "$(MIGRATION_SCOPE_PIN)"
	python3 qualification/cli/verify-scope.py "$(MIGRATION_PROJECT)" "$(MIGRATION_SCOPES)" "$(MIGRATION_SCOPE_PIN)"

MIGRATION_SEQUENCE ?= work/migration-sequence
.PHONY: migration-sequence migration-sequence-audit
migration-sequence: build-harness
	@test -n "$(MIGRATION_SCOPE_PIN)" || { echo 'Set MIGRATION_SCOPE_PIN to the reviewed scope digest'; exit 1; }
	$(NODE) distribution/cli/main.mjs sequence "$(MIGRATION_SCOPES)" "$(MIGRATION_SCOPE_PIN)" "$(MIGRATION_SEQUENCE)"

migration-sequence-audit: build-harness
	@test -n "$(MIGRATION_SEQUENCE_PIN)" || { echo 'Set MIGRATION_SEQUENCE_PIN to the reviewed plan digest'; exit 1; }
	$(NODE) distribution/cli/main.mjs sequence audit "$(MIGRATION_SEQUENCE)" "$(MIGRATION_SEQUENCE_PIN)"
	python3 qualification/cli/verify-sequence.py "$(MIGRATION_SEQUENCE)" "$(MIGRATION_SEQUENCE_PIN)"
