import copy
from contextlib import closing
import importlib.util
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('pairs', Path(__file__).with_name('pair.py'))
pairs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pairs)


class PairTests(unittest.TestCase):
    def test_report_reopens_database_and_detects_rehashed_corruption(self):
        r = pairs.summaries.r
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            db = directory / 'events.db'
            r.prepare_db(db, {'seedRows': 1})
            for phase in ['warmup', 'measure']:
                (directory / (phase + '-requests.ndjson')).write_text('')
            (directory / 'process-samples.csv').write_text('phase,role\n')
            profile = {'seedRows': 1, 'measureSeconds': 10}
            manifest = dict(status='valid', runId='report-test', scope='smoke', gitSha='sha',
                            startedUtc='start', finishedUtc='end', platform={}, caveats=[],
                            profile=profile, fixtureSha256='fixture', requestSequenceSha256='sequence',
                            initialDatabase={'sha256': 'seed'}, summary=r.summarize([], [], profile),
                            phases=[], databaseVerification=r.inspect_db(db, [], 1))
            def save():
                manifest['artifacts'] = {p.name: r.digest(p) for p in directory.iterdir() if p.name != 'manifest.json'}
                r.atomic(directory / 'manifest.json', manifest)
            save()
            self.assertEqual(pairs.summaries.review(directory)['status'], 'valid')
            with closing(sqlite3.connect(db)) as connection, connection:
                connection.execute("UPDATE logs SET message='corrupted'")
            save()  # Updating hashes cannot hide a row that fails independent verification.
            with self.assertRaisesRegex(RuntimeError, 'Seed row missing or altered'):
                pairs.summaries.review(directory)

    def manifests(self):
        a = dict(variant='A-typescript', pair='p001', profile={'rate': 20},
                 scope='smoke-not-publishable', experiment='E1', fixtureSha256='fixture',
                 contractSha256='contract', schemaSha256='schema', requestSequenceSha256='sequence',
                 hostIdSha256='host', tools={'k6': 'pinned'}, runnerFiles={'run.py': 'hash'},
                 platform=dict(os='Darwin', arch='arm64', logicalCores=8, cpu='test', totalMemoryBytes=1024),
                 powerSettings='fixed', cpuModel='test', initialDatabase={'sha256': 'seed'},
                 service={'environment': {'HOST': '127.0.0.1'}, 'faultHooks': False},
                 startedUtc='2026-11-15T00:00:00+00:00', finishedUtc='2026-11-15T00:01:00+00:00',
                 sqlite=[{'role': role, 'metadata': {'version': '3.54.1', 'settings': {'synchronous': 2},
                          'compileOptions': [{'compile_options': 'THREADSAFE=2'}]}}
                         for role in ['writer', 'reader']])
        b = copy.deepcopy(a)
        b.update(variant='B-rust-equivalent', startedUtc='2026-11-15T00:02:00+00:00',
                 finishedUtc='2026-11-15T00:03:00+00:00')
        return a, b

    def test_workload_input_host_build_and_power_mismatches_fail(self):
        for key in ['pair', 'profile', 'scope', 'fixtureSha256', 'requestSequenceSha256',
                    'hostIdSha256', 'runnerFiles', 'powerSettings']:
            with self.subTest(key=key):
                a, b = self.manifests(); b[key] = 'changed'
                with self.assertRaisesRegex(RuntimeError, 'Unmatched'):
                    pairs.match(a, b)

    def test_durability_difference_and_enabled_faults_fail(self):
        a, b = self.manifests(); b['sqlite'][0]['metadata']['settings']['synchronous'] = 1
        with self.assertRaisesRegex(RuntimeError, 'SQLite settings'):
            pairs.match(a, b)
        a, b = self.manifests(); b['service']['faultHooks'] = True
        with self.assertRaisesRegex(RuntimeError, 'fault hooks'):
            pairs.match(a, b)

    def test_compile_option_difference_is_explicit(self):
        a, b = self.manifests()
        b['sqlite'][0]['metadata']['compileOptions'] = [{'compile_options': 'THREADSAFE=1'}]
        self.assertEqual(pairs.match(a, b)[0], {'role': 'writer', 'onlyA': ['THREADSAFE=2'], 'onlyB': ['THREADSAFE=1']})

    def test_overlap_and_absent_provenance_fail(self):
        a, b = self.manifests(); b['startedUtc'] = a['startedUtc']
        with self.assertRaisesRegex(RuntimeError, 'concurrently'):
            pairs.match(a, b)
        a, b = self.manifests(); del b['hostIdSha256']
        with self.assertRaisesRegex(RuntimeError, 'Missing pairing'):
            pairs.match(a, b)


if __name__ == '__main__':
    unittest.main(verbosity=2)
