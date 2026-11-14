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
test-contract: build-harness
	npm run test:contract
test-recovery: build-harness build-ts
	RUSTBUCKET_TARGET=typescript RUSTBUCKET_TEST_BINARY=dist/tests/service/test-main.js $(NODE) --test dist/tests/contract/failure.test.js
test-ts: build-harness build-ts
	npm run test:unit
	RUSTBUCKET_TARGET=typescript RUSTBUCKET_TEST_BINARY=dist/tests/service/test-main.js npm run test:contract
verify: check-spec test-harness test-ts
	npm run check
	npm run lint
	npm run format:check
	git diff --check
