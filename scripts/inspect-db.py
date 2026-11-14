"""Read-only inspection, invoked after service termination. Never initializes DB."""
import json
import sqlite3
import sys
from pathlib import Path

path = Path(sys.argv[1]).resolve()
with sqlite3.connect(path.as_uri() + '?mode=ro', uri=True) as db:
    db.execute('PRAGMA query_only=ON')
    db.row_factory = sqlite3.Row
    rows = [dict(r) for r in db.execute('SELECT * FROM logs ORDER BY timestamp_ms DESC,id COLLATE BINARY DESC')]
    print(json.dumps({
        'rows': rows, 'integrity': db.execute('PRAGMA integrity_check').fetchone()[0],
        'user_version': db.execute('PRAGMA user_version').fetchone()[0],
        'page_size': db.execute('PRAGMA page_size').fetchone()[0],
        'journal_mode': db.execute('PRAGMA journal_mode').fetchone()[0],
        'indexes': [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_logs_%' ORDER BY name")],
        'sqlite_version': sqlite3.sqlite_version,
        'compile_options': [r[0] for r in db.execute('PRAGMA compile_options')]
    }))
