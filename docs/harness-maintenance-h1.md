# H1: macOS zombie-process cleanup

F09 intermittently failed with `kill EPERM` after Rust had drained its admitted
writes. The December 5 investigation reproduced the unchanged test failure on
attempt 6 of a bounded diagnostic run. At both failed group signals, `ps` showed
the owned service as `Z` (dead but unreaped), while Node's `exitCode` and
`signalCode` were still null. Node subsequently emitted `exit` and `close` with
code 0. The first error came from `stop()`; the second came from `cleanup()` and
masked the first in the original test output.

This is a process-harness race. Apple's published
[XNU signal implementation](https://github.com/apple-oss-distributions/xnu/blob/f6217f891ac0bb64f3d375211650a4c1ff8ca1ea/bsd/kern/kern_sig.c#L1675-L1720)
excludes zombies during explicit process-group iteration and returns `EPERM`
when no eligible member is found. The reviewed source explains the observed
behavior; it is not claimed to be the exact source revision of the installed
kernel. The native regression independently confirms the behavior on this Mac.
[Node's documentation](https://nodejs.org/download/release/v26.13.1/docs/api/child_process.html#event-close)
also distinguishes process exit from the later closure of its stdio streams.
Checking only an already-delivered `exit` event would not cover the observed
interval before Node received either event.

## Narrow correction

`Service.stop()` now retains a Darwin `EPERM` from its initial group signal and
waits for the actual child `close` event within its existing deadline. It returns
the real exit status, including nonzero codes. If closure is not confirmed, it
throws the original permission error. Other signal errors and non-Darwin behavior
remain errors; normal timeout/forced-kill behavior is unchanged. No deadline is
increased and `Service.signal()` remains strict.

`cleanup()` removes its scratch directory only after confirmed closure. A live
child whose termination is denied therefore retains its directory for diagnosis
and subsequent cleanup; it is never reported as successfully cleaned up.

## Regression evidence

The lifecycle fixture has only readiness/health and a controlled exit command;
it does not implement ingestion or SQLite. Tests block the parent's JS loop and
poll the actual OS process state until the owned child is a zombie. They then
exercise the real group signal and harness termination. This is a state handshake,
not a sleep used to guess when a child exited. On macOS the group probe must
produce `EPERM`; Linux's native result is checked separately.

- H08.0 / H08.7: preserve actual zero and nonzero exit codes for unreaped children.
- H09: cleanup waits for closure before removing the directory.
- H10: a synthetic permission denial against a live, responsive child still
  fails; its directory is preserved until termination is possible.
- H11: unrelated signal errors remain errors.

The original harness failed four of these five cases after a clean test build.
A final isolated control used the identical compiled 12-case test module with
the original helper: eight passed and those same four failed.
The fixed harness passed all 12 lifecycle/fixture tests, including the original
timeout, forced-kill and leak checks. The first new test build exposed missing
strict callback annotations; these were corrected. A separate test-file layout
also overlapped fixtures with the existing directory-leak assertion. The new
cases now run sequentially in the original test file; that assertion was not
changed. All initial failures remain in the external validation archive.

## Scope and reproduction

```sh
make test-harness
make verify test-bench test-report demo
RUSTBUCKET_TARGET=rust RUSTBUCKET_BINARY=target/release/rustbucket RUSTBUCKET_TEST_BINARY=target/test-hooks/debug/rustbucket node --test --test-name-pattern='^F09 ' dist/tests/contract/failure.test.js
```

H1 versions the test process helper, not either service. All existing HTTP,
persistence, crash and recovery assertions in `tests/contract` remain unchanged,
as do schema, dependencies, resource limits, production builds, baseline tags and
historical benchmark code/evidence. Both services must pass the same assertions
with the corrected helper. The frozen comparison checkout retains its historical
harness; this maintenance does not rewrite or relabel it. No performance result
or Rust optimization is introduced. Linux correctness CI is not a controlled
Linux benchmark; the dedicated-host prerequisite remains outstanding.

Exact commands, counts and raw-artifact hashes are recorded in
[the H1 gate](evidence/harness-h1-gate.json); current delivery status is in
[progress](progress.md).
