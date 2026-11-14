"""Independent real SQLite checks of schema, constraints, rollback and settings."""
import hashlib
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

SCHEMA=Path('storage/schema.sql').read_text()
class SchemaTests(unittest.TestCase):
    def setUp(self):
        self.scratch=tempfile.TemporaryDirectory(prefix='rustbucket-schema-')
        self.path=Path(self.scratch.name)/'events.db'
        self.db=sqlite3.connect(self.path,isolation_level=None)
        self.db.execute('PRAGMA page_size=4096')
        self.assertEqual(self.db.execute('PRAGMA journal_mode=WAL').fetchone()[0],'wal')
        for setting in ['synchronous=FULL','busy_timeout=5000','cache_size=-2048','wal_autocheckpoint=1000']:self.db.execute('PRAGMA '+setting)
        self.db.executescript('BEGIN IMMEDIATE;\n'+SCHEMA+'\nCOMMIT;')
    def tearDown(self):
        self.db.close(); self.scratch.cleanup()
    def test_version_columns_indexes(self):
        self.assertEqual(self.db.execute('PRAGMA user_version').fetchone()[0],1)
        self.assertEqual([r[1] for r in self.db.execute('PRAGMA table_info(logs)')],['id','timestamp_ms','service','level','message'])
        names={r[1] for r in self.db.execute('PRAGMA index_list(logs)')}
        self.assertEqual(names,{'sqlite_autoindex_logs_1','idx_logs_time_id','idx_logs_service_time_id','idx_logs_level_time_id','idx_logs_service_level_time_id'})
        expected={'idx_logs_time_id':['timestamp_ms','id'],'idx_logs_service_time_id':['service','timestamp_ms','id'],'idx_logs_level_time_id':['level','timestamp_ms','id'],'idx_logs_service_level_time_id':['service','level','timestamp_ms','id']}
        for name,columns in expected.items():
            details=[r for r in self.db.execute('PRAGMA index_xinfo('+name+')') if r[5]]
            self.assertEqual([r[2] for r in details],columns)
            self.assertTrue(all(r[4]=='BINARY' for r in details))
            self.assertEqual([r[3] for r in details[-2:]],[1,1])
    def test_constraints_rollback_and_binary_order(self):
        sql='INSERT INTO logs VALUES (?,?,?,?,?)'
        for id in ['A','a','z']:self.db.execute(sql,(id,1,'s','info','synthetic'))
        self.assertEqual([r[0] for r in self.db.execute('SELECT id FROM logs ORDER BY timestamp_ms DESC,id COLLATE BINARY DESC')],['z','a','A'])
        self.db.execute('BEGIN IMMEDIATE')
        self.db.execute(sql,('new',2,'s','info','synthetic'))
        with self.assertRaises(sqlite3.IntegrityError):self.db.execute(sql,('A',2,'s','info','synthetic'))
        self.db.execute('ROLLBACK')
        self.assertEqual(self.db.execute("SELECT count(*) FROM logs WHERE id='new'").fetchone()[0],0)
        with self.assertRaises(sqlite3.IntegrityError):self.db.execute(sql,('bad',2,'s','fatal','synthetic'))
    def test_connection_settings_and_read_only(self):
        for key,val in {'synchronous':2,'busy_timeout':5000,'cache_size':-2048,'wal_autocheckpoint':1000,'page_size':4096}.items():self.assertEqual(self.db.execute('PRAGMA '+key).fetchone()[0],val)
        with sqlite3.connect(self.path) as reader:
            reader.execute('PRAGMA query_only=ON')
            with self.assertRaises(sqlite3.OperationalError):reader.execute("INSERT INTO logs VALUES ('x',0,'s','info','synthetic')")
        self.assertEqual(self.db.execute('PRAGMA integrity_check').fetchone()[0],'ok')
    def test_schema_hash(self):
        expected=json.loads(Path('spec/hashes.json').read_text())['storage/schema.sql']
        self.assertEqual(hashlib.sha256(Path('storage/schema.sql').read_bytes()).hexdigest(),expected)

if __name__=='__main__':unittest.main(verbosity=2)
