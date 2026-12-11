# Reusable HTTP and state verification — G2

This adapter checks a local HTTP replacement against a declared scenario contract
and a recorded original. It knows no log-ingestion endpoint or database schema.
Readiness, commands, environment, requests and independent state inspection are
configuration. The included RustBucket adapter supplies the application-specific
API expectations and read-only SQLite query.

## Run the real service example

With the repository's pinned tools and installed dependencies:

```sh
make test-migration
make migration-http-example MIGRATION_HTTP_RUN=work/my-http-migration
```

Use a fresh output path. This builds both services, records TypeScript, checks
current Rust M2 and audits the resulting report. Three scenarios contain 22
observations per target: empty state, committed rows, duplicate-batch rollback,
reads across graceful/forced stops, invalid UTF-8, duplicate JSON keys and fresh
state between scenarios. Five independent inspections verify rows, integrity,
schema version, page size, WAL mode and indexes after process termination.
This is additional correctness evidence, not a replacement for the unchanged
117-case contract suites or an A/B performance experiment.

## Use another project

Copy and adapt [`migration.json`](../examples/migration/rustbucket/migration.json).
Build your original and replacement explicitly first. Then, from a built
RustBucket checkout:

```sh
node dist/scripts/migrate-http.js record /path/to/migration.json work/http-original-v1
node dist/scripts/migrate-http.js check /path/to/migration.json work/http-original-v1 work/http-port-001
node dist/scripts/migrate-http.js audit work/http-port-001
```

Exit 0 means that operation passed; a failed run or invalid audit exits nonzero.
Reports and state are retained, including failures. Existing output directories
are never overwritten. Configuration errors occur before run creation. The G1
command interface remains available separately as `scripts/migrate.ts`.

The configuration schema is `rustbucket/migration-http-v1`:

| Field | Meaning |
|---|---|
| `project` | Project directory relative to the configuration file |
| `original`, `candidate` | `command` argv array, nonempty project-relative `sources` inventory, `cwd` (`project` or `state`), explicit string `env` |
| `inspector` | Independent command and source inventory; runs from the scenario state directory only after the server stops |
| `prepare` | Optional command/source inventory, or `null`; initializes fresh scenario state before startup |
| `readiness` | A stdout JSON-line `match` object, integer `portKey`, and HTTP `probe` request/expectation |
| `timeoutMs` | 10–60,000 ms per startup wait, probe/request, shutdown and adapter command |
| `maxBytes` | 1–1,048,576 bytes per request body, response body, inspector output, initial file set and server's combined output across one lifetime |
| `obligations` | Unique declared behavior identifiers, each mapped to at least one scenario |
| `scenarios` | IDs, covered obligations, initial UTF-8 `files` and ordered `steps` |

`{project}`, `{node}` and `{state}` expand in server/adapter command arguments;
the same placeholders expand in server environment values. Executable paths must
be absolute, use `{project}`, or resolve through PATH. The resolved executable and
declared sources are hashed before and after the run. Original, inspector or
preparer drift rejects replay; changing candidate code is allowed. Include all
relevant scripts, imports, binaries, configuration and lockfiles in the inventory.
The RustBucket adapter includes its locked SQLite JS loader and packaged native
addons; its first missing-path attempt remains recorded rather than bypassed.

Each scenario gets a new state directory, independently for original and candidate.
Use `{state}` for database/file locations. Some applications require the project
working directory to read assets: set `cwd: "project"` while keeping their database
path in `{state}`. The defaults for HOME/TMPDIR remain the state directory. The
environment otherwise contains PATH, C locale and UTC plus explicit `env` values.
Commands are literal argv, with no implicit shell expansion, install or build.

The server must bind to loopback and emit a newline-terminated JSON readiness
event containing its actual ephemeral port. Both the matching fields and port key
are configurable; no fixed health path/body is built in. An application without
that protocol needs a reviewed wrapper. Requests go only to `127.0.0.1` at that
port; redirects are recorded, never followed. Fixed remote URLs, TLS, WebSockets
and production traffic replay are not supported by this version.

## Steps and independent state

- `start`: starts the configured server and records the configured readiness
  probe response. It must match before later steps run.
- `request`: supplies `method`, origin-form `path`, lowercase string `headers`,
  canonical `bodyBase64`, and an `expect` response contract.
- `stop`: sends `SIGTERM` or `SIGKILL` and compares the actual `code`/`signal`
  against `expect`. Timeout or forced cleanup cannot become a graceful pass.
- `inspect`: executes the independent inspector after confirmed closure and
  compares its parsed JSON output with `expect`. Exit must be 0, stderr empty,
  and the full bounded stdout valid JSON. Failed raw inspector results are retained.

State remains between steps in a scenario, so `stop → inspect → start` checks
restart behavior. Inspection while running, a second concurrent start, requests
while stopped or finishing without a stopped inspection are configuration errors.
Every scenario must end in `inspect`. A non-null preparer runs once in fresh state
and must exit 0 with empty stdout/stderr; its result is recorded and audited.

Keep the inspector independent of the implementation under test. The example's
Python adapter opens SQLite read-only, enables `query_only`, and checks exact rows
and metadata. It does not initialize missing databases. Another project can use
its own database query or file-state inspector. The tool does not infer storage
semantics, reset external databases automatically, or establish that the inspector
is correct merely because it is a different process.

## Response comparison and evidence

An expected response specifies `status`, selected `headers` and either
`body: {"json": ...}` or `body: {"base64": "..."}`. JSON object key order and
whitespace do not matter; array ordering and values do. Invalid UTF-8, duplicate
decoded keys, non-finite values, unsafe integers and negative zero are rejected
in JSON mode. Other JSON numbers use JavaScript's binary64 representation: choose
byte mode for exact numeric text or precision beyond that representation.

Selected headers compare exactly, with `null` meaning absent. `$json` explicitly
accepts `application/json`, optionally with a UTF-8 charset parameter. Unlisted
headers are excluded from the contract, while their raw values remain recorded.
Byte mode preserves response bytes exactly; request bytes are never parsed or
re-encoded by the runner. HTTP framing is handled by Node's HTTP/1 client, so this
is not a raw TCP framing or request-smuggling tester.

Reports retain raw response bytes/headers, inspector results, process output and
actual exits, configuration, platform and fingerprints. Replacement reports embed
their original baseline. Audit recomputes semantic results, exact ordered coverage,
preparation outcomes and exit consistency; contradictory failure diagnostics
cannot be promoted by changing a summary flag or recomputing its checksum.
Checksums are integrity checks, not signatures proving who produced the evidence.

At most 100 scenarios and 100 steps per scenario are accepted. Recorded observations
and server diagnostics have a 16 MiB aggregate budget. A failed/incomplete run
cannot pass audit. SIGINT/SIGTERM while a server or adapter command is active
terminates owned work and records failure; SIGKILL cannot be intercepted. Timers
depend on an executing host/event loop, not a guarantee across host suspension.
On this Mac, use `caffeinate -i` for long checks.

This executes trusted code with the caller's permissions, not inside an OS
sandbox. Source hashes cover the declared inventory, not every possible dependency
or shared library. Explicit environment values and application output may contain
sensitive data; use synthetic test state and store evidence appropriately. Child
processes that escape the owned process group or effects outside the configured
state/inspector remain outside the isolation model. Sequential scenarios do not
prove concurrency, in-flight crash atomicity, power-loss durability or production
cutover. The original service's stronger failure suite remains unchanged.

See the [product plan](MIGRATION_PRODUCT_PLAN.md) for assessment/agent handoff,
bridges, gradual adoption and third-party qualification that still remain.
