"""Guarded full reproduction must preserve the predeclared experiment."""
import copy
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'bench/runner'))
spec = importlib.util.spec_from_file_location('full_campaign', ROOT/'bench/runner/campaign.py')
c = importlib.util.module_from_spec(spec); spec.loader.exec_module(c)


class FullCampaignTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads((ROOT/c.PLAN).read_text())

    def test_only_recovery_version_changes_experiment(self):
        original = json.loads((ROOT/'bench/experiments/mac-exploratory-v1.json').read_text())
        candidate = copy.deepcopy(self.plan)
        candidate.pop('amendment'); candidate['version'] = 1
        candidate['recovery']['profile'] = 'recovery-final'
        self.assertEqual(candidate, original)
        self.assertEqual(c.validate(original)['maximumScheduledSeconds'], 14060)
        self.assertEqual(c.validate(self.plan)['maximumScheduledSeconds'], 14070)

    def test_actual_cli_defaults_to_guarded_profile_without_starting_trials(self):
        result = subprocess.run([sys.executable, str(ROOT/'bench/runner/campaign.py'),
            '--campaign-id', 'test-dry-run', '--dry-run'], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        value = json.loads(result.stdout)
        self.assertEqual(value['status'], 'not-executed')
        self.assertEqual(value['plan']['recovery']['profile'], 'recovery-final-v2')
        self.assertEqual(value['schedule']['maximumTrials'], 76)

    def test_guard_cannot_add_arrivals_or_change_deadline(self):
        for alteration in ['arrival', 'deadline', 'count']:
            with self.subTest(alteration=alteration), tempfile.TemporaryDirectory() as temp:
                root = Path(temp); profiles = root/'bench/workloads'; profiles.mkdir(parents=True)
                for source in (ROOT/'bench/workloads').glob('*.json'):
                    (profiles/source.name).write_bytes(source.read_bytes())
                path = profiles/'recovery-final-v2.json'; profile = json.loads(path.read_text())
                if alteration == 'arrival': profile['stages'][-1]['target'] = 1
                if alteration == 'deadline': profile['executorSeconds'] = 122
                if alteration == 'count': profile['expectedMeasureRequests'] = 70999
                path.write_text(json.dumps(profile))
                with patch.object(c, 'ROOT', root), self.assertRaises(ValueError):
                    c.validate(self.plan)

    def test_missing_manifest_is_retained_and_not_retried(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); (root/'bench/experiments').mkdir(parents=True)
            (root/c.PLAN).write_text(json.dumps(self.plan))
            awake = Mock(); awake.pid = 123; awake.poll.return_value = None
            def child(command, log, timeout):
                log.write_text('synthetic launch failure\n')
                return 2 if '--run-id' in command else 0
            with patch.object(c, 'ROOT', root), patch.object(c, 'validate', return_value={}), \
                 patch.object(c, 'frozen_campaign', return_value='frozen'), \
                 patch.object(c, 'child_run', side_effect=child), \
                 patch.object(c.r, 'command', return_value="Now drawing from 'AC Power'"), \
                 patch.object(c.platform, 'system', return_value='Darwin'), \
                 patch.object(c.platform, 'machine', return_value='arm64'), \
                 patch.object(c.subprocess, 'Popen', return_value=awake):
                self.assertEqual(c.run('synthetic', self.plan), 1)
                value = json.loads((root/'results/raw/synthetic/manifest.json').read_text())
                self.assertEqual(len(value['runs']), 1)
                self.assertEqual(value['runs'][0]['exitCode'], 2)
                self.assertEqual(value['runs'][0]['status'], 'launch-failed')
                self.assertIn('without a measurement manifest', value['error'])
                with self.assertRaises(FileExistsError): c.run('synthetic', self.plan)
            awake.terminate.assert_called_once()


if __name__ == '__main__':
    unittest.main(verbosity=2)
