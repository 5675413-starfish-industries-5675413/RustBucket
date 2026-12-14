.PHONY: doctor build-harness build-ts run-ts test-harness test-contract test-ts test-recovery check-spec verify
NODE ?= node
doctor:
	python3 scripts/check-env.py
build-harness:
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
