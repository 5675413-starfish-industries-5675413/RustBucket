# Required Phase 4 handoff

Start TS on a unique DB path, ingest a deterministic set, stop and await all
processes, independently inspect exact rows/integrity/schema. Start Rust on the
same path, read the first set, reject its duplicate IDs, insert a second set,
stop and independently inspect both. Restart TS, read both, reject Rust IDs,
then stop and verify all rows again. No simultaneous processes or live DB copy.
Use the unchanged external launch/HTTP/inspection harness and contract fixtures.
This is a test plan, not an executed interoperability test; Rust does not exist.
