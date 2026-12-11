"""RustBucket-specific read-only adapter; the generic runner knows no SQL schema."""
import json
import sqlite3
import sys
from pathlib import Path

path = Path(sys.argv[1]).resolve()
with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
    db.execute("PRAGMA query_only=ON")
    db.row_factory = sqlite3.Row
    print(json.dumps({
        "rows": [dict(row) for row in db.execute(
            "SELECT * FROM logs ORDER BY timestamp_ms DESC,id COLLATE BINARY DESC")],
        "integrity": db.execute("PRAGMA integrity_check").fetchone()[0],
        "user_version": db.execute("PRAGMA user_version").fetchone()[0],
        "page_size": db.execute("PRAGMA page_size").fetchone()[0],
        "journal_mode": db.execute("PRAGMA journal_mode").fetchone()[0],
        "indexes": [row[0] for row in db.execute(
            "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_logs_%' ORDER BY name")],
    }))
