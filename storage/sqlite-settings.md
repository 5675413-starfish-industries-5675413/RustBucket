# Shared SQLite settings

For a new file, verify/set page_size=4096 before tables or WAL. Initialize schema
inside BEGIN IMMEDIATE/COMMIT; user_version must be 1. Reject incompatible schema,
indexes, version or page size at startup; do not silently migrate existing data.

Both connections verify journal_mode=WAL, synchronous=FULL (2), busy_timeout=5000,
cache_size=-2048, wal_autocheckpoint=1000. Reader additionally query_only=ON.
Only one writer connection and one read connection, each confined to its worker.
INSERT values use bound parameters and one transaction per HTTP batch. Retain
all four indexes. Reads use short transactions and binary ID tie-breaking.

Record sqlite_version() and PRAGMA compile_options from each executable. The
Python inspector and CLI versions are independent and must not be represented
as the service binding version. Run integrity_check after clean or forced stop.
Never copy a live DB without WAL; snapshots use SQLite backup or closed files.
