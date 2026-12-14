# Incremental HTTP adoption

Use one local bridge per checked HTTP component. Each bridge has a stable
loopback port for its lifetime, an independent control stream and a dedicated
state directory. It starts with the original implementation on every launch.
Enabling a candidate changes only that bridge. No write is mirrored or retried.

## Try it with the two RustBucket services

Use the pinned tools and dependencies from the README. From any directory,
replace the checkout path in this command. Choose two new output paths on each run.

```sh
make -C /path/to/RustBucket migration-adoption-example \
  MIGRATION_ASSESSMENT_RUN=work/assessment-01 \
  MIGRATION_ADOPTION_RUN=work/adoption-01
```

The target runs G3, starts the actual CLI and sends seven HTTP requests. It
writes through TypeScript, enables Rust, reads and writes, verifies atomic
duplicate rejection, disables Rust and reads and writes again. It then opens
SQLite independently in read-only mode, checks integrity and compares all
columns of all three expected rows. The output contains `events.jsonl`,
`summary.json` and `state/events.db`. This is synthetic correctness evidence.

## Control a component

After the example, run this in the checkout to try a separate state directory.

```sh
node dist/scripts/adopt-migration.js logs work/assessment-01/http/status-checked work/interactive-logs
```

For your own application, substitute its [checked HTTP status](migration-assessment-v1.md),
a component name matching `[a-z][a-z0-9-]{0,62}` and a dedicated directory.
Read the JSON line with `"event":"listening"` and point a local client at
`http://127.0.0.1:PORT` using the printed port. Keep the application path intact.
For the example, try `curl -i http://127.0.0.1:PORT/health` in another terminal.
Send one command per line on the original terminal. Control is never exposed
through the HTTP listener.

| Command | Result |
| --- | --- |
| `status` | Reports owner, fallback, active count, switching, closing and blocked state |
| `enable` | Revalidates G3 and attempts to transfer ownership to the candidate |
| `disable` | Returns ownership to the pinned original, retaining candidate writes |
| `quit` or EOF | Closes admission, drains, stops the owner and verifies state before releasing the lock |

Wait for the next status before treating a change as effective. Confirm
`owner`, `fallback` and `blocked`. An enable attempt can leave the original
serving. Repeating a selection of the current owner makes no transfer. Explicitly
selecting the original clears a previous fallback flag. On a normal quit the
last event is `closed`. A blocked transfer exits the CLI with an error.

## Eligibility and ownership

- G3 must audit as checked against the live project, tools and evidence. The
  entire HTTP configuration, including the candidate environment and working
  directory, must match its G2 check. Each launch rechecks executable and
  source identity. A rollback uses the pinned original and inspector even if
  the candidate files have since changed.
- Use only trusted local commands and synthetic or separately backed-up state.
  Each server must use the state directory as its working directory or reference
  `{state}` in its command or environment. Both must use the same storage layout,
  bind privately to loopback, terminate cleanly on SIGTERM with exit code zero
  and accept a side-effect-free GET or HEAD readiness probe. The bridge never
  seeds or resets state. Use `prepare: null`. Empty directories may be initialized
  by the original. Existing data must pass inspection before and after startup.
- The inspector must be deterministic, read-only and safe with a quiescent live
  server as well as a stopped server. Include all relevant logical state and
  schema invariants. Exclude transient files like `.rustbucket-owner`. The bridge
  compares strict JSON digests. It cannot detect omitted effects, verify a
  dishonest adapter, undo irreversible schema changes or coordinate writes
  to external services. Rehearse both directions on a copy first.
- The exclusive lock covers cooperating bridges using that directory. No other
  process may write to the state or call the child listener directly. Don't
  share files via links or use external writers, detached daemons, background
  mutators or separate state directories for the same data. The tool cannot
  enforce isolation against arbitrary programs. It provides no distributed lock.

## Transfers and failures

The bridge closes admission during a switch, drains admitted work and inspects
state before and after a clean owner exit. Only then can it start another
process. It checks readiness and the same logical state before admitting traffic.
A gate failure leaves the original in place. If candidate startup fails, the
bridge confirms process cleanup and unchanged state before restarting and
checking the original. An unsafe transition, failed rollback or owner crash
blocks requests. No failure triggers a second dispatch of a client request.

Responses identify the route in `X-RustBucket-Owner` and `X-RustBucket-Fallback`.
JSON events include component, owner, fallback, reason for fallback, state
hashes and per-process request IDs on dispatch and response. The bridge omits
request paths, query strings, headers and bodies from events. Consume stdout
continuously. The stream is operational evidence, not a durable transaction log.

- A request refused during transfer, saturation or a blocked state gets 503.
  A request over the body budget gets 413. Neither reaches a backend.
- A backend HTTP error is returned directly. A timeout or connection failure
  after dispatch returns 502 with `outcome_unknown` when possible. A client
  disconnect can also hide a commit. Reconcile with persisted state before any
  manual retry. Switching back preserves committed writes and cannot determine
  exactly-once delivery.
- Use `quit` for normal shutdown. Treat interruptions, a retained lock or an
  unclean exit as incidents. Stop traffic, confirm that both the controller
  and its owned process group have terminated, preserve a copy, inspect the
  data and reconcile outstanding requests. Only after that review may an
  operator remove the stale lock and restart on the verified original. A PID
  alone is insufficient. If state is incompatible, recover from a reviewed
  backup and reconcile newer writes before restarting.

## Bounds and scope

The bridge accepts up to eight concurrent requests, 32 connections and one
request per connection. Request and response bodies are buffered within G2's
`maxBytes` (at most 1 MiB each). The inspector and each server's cumulative
output also use this budget. Use a compact deterministic state digest for
larger datasets. The RustBucket example inspector enumerates every row and is
suitable only for small data. G2's deadline applies per operation.
The listener accepts origin-form HTTP/1 requests, rejects duplicate forwarded
request headers, strips hop-by-hop and reserved routing headers, and rebuilds
framing and Host. Streaming, trailers, protocol upgrades, public traffic, TLS,
desktop bindings and production orchestration are outside this version.
For the independent JSON Server migration and clean package installation,
see [G5 qualification](migration-qualification-v1.md).
