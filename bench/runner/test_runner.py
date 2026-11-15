from contextlib import closing
import argparse
import os
import shutil
import sys
import time
from unittest.mock import patch
import importlib.util
import json
import sqlite3
import subprocess
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('runner', Path(__file__).with_name('run.py'))
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)

class RunnerTests(unittest.TestCase):
    def test_fixture_generation_reproduces_bytes(self):
        path=r.ROOT/'bench/datasets/fixtures.json'
        before=path.read_bytes()
        subprocess.run(['node','bench/datasets/generate.mjs'],cwd=r.ROOT,check=True)
        self.assertEqual(path.read_bytes(),before)

    def test_independent_verifier_detects_changed_or_missing_ack(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/'events.db'
            r.prepare_db(db,{'seedRows':0})
            e={'id':'test-ack','timestamp':'1970-01-01T00:00:00.001Z','service':'s','level':'info','message':'synthetic'}
            records=[{'method':'POST','status':201,'accepted':1,'events':[e]}]
            with self.assertRaisesRegex(RuntimeError,'missing or altered'):
                r.inspect_db(db,records,0)
            with closing(sqlite3.connect(db)) as c, c:c.execute('INSERT INTO logs VALUES (?,?,?,?,?)',('test-ack',1,'s','info','synthetic'))
            self.assertEqual(r.inspect_db(db,records,0)['acknowledgedExactMatches'],1)
            with closing(sqlite3.connect(db)) as c, c:c.execute("UPDATE logs SET message='wrong'")
            with self.assertRaisesRegex(RuntimeError,'missing or altered'):
                r.inspect_db(db,records,0)

    def test_rejection_and_ambiguous_outcome_distinguished(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/'events.db';r.prepare_db(db,{'seedRows':0})
            with closing(sqlite3.connect(db)) as c, c:c.execute("INSERT INTO logs VALUES ('x',0,'s','info','synthetic')")
            record={'method':'POST','status':0,'events':[{'id':'x'}]}
            self.assertEqual(r.inspect_db(db,[record],0)['ambiguousPersisted'],1)
            record['status']=429
            with self.assertRaisesRegex(RuntimeError,'Rejected'):
                r.inspect_db(db,[record],0)

    def test_seed_corruption_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/'events.db';r.prepare_db(db,{'seedRows':5})
            self.assertEqual(r.inspect_db(db,[],5)['persistedRows'],5)
            with closing(sqlite3.connect(db)) as c, c:c.execute("UPDATE logs SET message='corrupt' WHERE id='seed-000004'")
            with self.assertRaisesRegex(RuntimeError,'Seed row'):
                r.inspect_db(db,[],5)

    def test_success_latency_not_mixed_with_rejection(self):
        records=[{'phase':'measure','method':'POST','status':201,'durationMs':10,'events':[{},{}]}, {'phase':'measure','method':'POST','status':429,'durationMs':1,'events':[]}]
        report=r.summarize(records,[],{'measureSeconds':2})
        self.assertEqual(report['successfulEventsPerSecond'],1)
        self.assertEqual(report['latencyByMethodStatus']['POST:201']['p95Ms'],10)
        self.assertEqual(report['outcomes'],{'POST:201':1,'POST:429':1})

    def test_atomic_manifest_replacement(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'manifest.json';r.atomic(p,{'status':'invalid'});r.atomic(p,{'status':'valid'})
            self.assertEqual(json.loads(p.read_text())['status'],'valid');self.assertFalse(p.with_suffix('.tmp').exists())

    def test_missing_k6_is_failure_with_retained_manifest(self):
        previous=Path.cwd()
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);(root/'bench/workloads').mkdir(parents=True)
            (root/'bench/workloads/write-small.json').write_text(json.dumps({'name':'write-small'}))
            binary=root/'bin';binary.mkdir()
            for tool in ['node','npm','python3']:
                (binary/tool).symlink_to(shutil.which(tool))
            try:
                with patch.object(r,'ROOT',root), patch.dict(os.environ,{'PATH':str(binary)}):
                    code=r.run(argparse.Namespace(profile='write-small',smoke=False,run_id='missing-k6',pair='p0001'))
                manifest=json.loads((root/'results/raw/missing-k6/manifest.json').read_text())
                self.assertEqual(code,1);self.assertEqual(manifest['status'],'invalid')
                self.assertIn('Missing prerequisite: k6',manifest['validity']['reasons'][0])
            finally:os.chdir(previous)

    def test_sampler_records_known_live_process_and_stops(self):
        with tempfile.TemporaryDirectory() as tmp:
            child=subprocess.Popen([sys.executable,'-c','import time;time.sleep(5)'],start_new_session=True)
            sampler=r.Sampler(Path(tmp)/'samples.csv',Path(tmp)/'missing.db',child)
            try:
                sampler.thread.start();time.sleep(.7);sampler.stop()
                samples=[x for x in sampler.rows if x['role']=='service']
                self.assertGreaterEqual(len(samples),3)
                self.assertTrue(all(x['rssBytes']>0 for x in samples))
                self.assertEqual(sampler.errors,[])
                self.assertFalse(sampler.thread.is_alive())
            finally:
                sampler.stop();r.terminate(child)

if __name__=='__main__':unittest.main(verbosity=2)
