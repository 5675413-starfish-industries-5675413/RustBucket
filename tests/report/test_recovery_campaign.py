"""The E3 amendment must not weaken validity or overwrite failed evidence."""
import copy
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'bench/runner'))
spec = importlib.util.spec_from_file_location('recovery_campaign', ROOT/'bench/runner/recovery_campaign.py')
c = importlib.util.module_from_spec(spec); spec.loader.exec_module(c)


class RecoveryCampaignTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads(c.PLAN.read_text())
        self.profile = json.loads((ROOT/'bench/workloads/recovery-final-v2.json').read_text())
        self.original = json.loads((ROOT/'bench/workloads/recovery-final.json').read_text())

    def test_guard_preserves_offered_count_and_recovery_window(self):
        schedule = c.validate(self.plan, self.profile, self.original)
        self.assertEqual(schedule['trials'], 10)
        self.assertEqual(schedule['expectedMeasureRequestsPerTrial'], 71000)
        self.assertEqual(schedule['loadSecondsPerTrial'], 120)
        self.assertEqual(schedule['executorDeadlineSeconds'], 121)

    def test_rejects_weakened_or_changed_acceptance_settings(self):
        for field in ['expectedMeasureRequests', 'recoveryPostP95Ms', 'recoveryGetP95Ms',
                      'recoveryTailSeconds', 'recoverySustainSeconds', 'vus', 'seed', 'batchSize']:
            with self.subTest(field=field):
                profile = copy.deepcopy(self.profile); profile[field] += 1
                with self.assertRaises(ValueError):
                    c.validate(self.plan, profile, self.original)

    def test_rejects_extra_arrivals_and_load_duration_changes(self):
        for stage, field in [(-1, 'target'), (2, 'duration')]:
            profile = copy.deepcopy(self.profile)
            profile['stages'][stage][field] = 1 if field == 'target' else '59s'
            with self.assertRaises(ValueError):
                c.validate(self.plan, profile, self.original)

    def test_requires_five_pairs_and_original_120_second_load(self):
        plan = dict(self.plan, repetitions=4)
        with self.assertRaises(ValueError):
            c.validate(plan, self.profile, self.original)
        original = dict(self.original, expectedMeasureRequests=70999)
        with self.assertRaises(ValueError):
            c.validate(self.plan, self.profile, original)

    def test_invariants_reject_host_power_and_binary_changes(self):
        prior = {'commonInvariants': {k: k for k in ['tools', 'hostIdSha256', 'fixtureSha256',
                  'schemaSha256', 'contractSha256', 'powerSource', 'powerSettings']},
                 'variantInvariants': {'rust': {'binaries': {'rust': 'frozen'}, 'sqlite': 'same'}}}
        prior['commonInvariants']['platform'] = {'arch': 'arm64'}
        data = {**copy.deepcopy(prior['commonInvariants']), 'binaryHashes': {'rust': 'frozen'}, 'sqlite': 'same'}
        c.compare_invariants(data, prior, 'rust')
        for key in ['hostIdSha256', 'powerSource', 'binaryHashes']:
            altered = dict(data); altered[key] = 'changed'
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                c.compare_invariants(altered, prior, 'rust')

    def failed_launch(self, missing_manifest):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); raw = root/'results/raw'; raw.mkdir(parents=True)
            prior = raw/self.plan['priorContinuation']; prior.mkdir()
            (prior/'manifest.json').write_text(json.dumps({'status': 'stopped'}))
            plan = dict(self.plan, priorContinuationSha256=c.r.digest(prior/'manifest.json'))
            calls = []
            def child(cmd, log, timeout):
                calls.append(cmd); log.write_text('synthetic controller test\n')
                if '--run-id' in cmd:
                    run_id = cmd[cmd.index('--run-id')+1]
                    if not missing_manifest:
                        path = raw/run_id; path.mkdir()
                        (path/'manifest.json').write_text(json.dumps({'status': 'invalid'}))
                    return 2 if missing_manifest else 1
                return 0
            awake = Mock(); awake.poll.return_value = None
            with patch.object(c, 'ROOT', root), patch.object(c, 'PLAN', ROOT/'bench/experiments/mac-recovery-v2.json'), \
                 patch.object(c.c, 'frozen_campaign', return_value='frozen'), \
                 patch.object(c.c, 'child_run', side_effect=child), \
                 patch.object(c.r, 'command', return_value="Now drawing from 'AC Power'"), \
                 patch.object(c.platform, 'system', return_value='Darwin'), \
                 patch.object(c.platform, 'machine', return_value='arm64'), \
                 patch.object(c.subprocess, 'Popen', return_value=awake):
                self.assertEqual(c.run('synthetic', plan, self.profile, {}), 1)
                manifest = json.loads((raw/'synthetic/manifest.json').read_text())
                self.assertEqual(manifest['status'], 'stopped')
                self.assertEqual(len(manifest['runs']), 1)
                self.assertEqual(manifest['runs'][0]['status'], 'launch-failed' if missing_manifest else 'invalid')
                self.assertEqual(manifest['runs'][0]['exitCode'], 2 if missing_manifest else 1)
                if missing_manifest:
                    self.assertIn('Runner exited 2 without a measurement manifest', manifest['error'])
                self.assertEqual(sum('--run-id' in cmd for cmd in calls), 1)
                with self.assertRaises(FileExistsError):
                    c.run('synthetic', plan, self.profile, {})
            awake.terminate.assert_called_once()

    def test_invalid_first_trial_is_retained_and_never_retried(self):
        self.failed_launch(False)

    def test_cli_launch_failure_retains_exit_code_and_stops_without_retry(self):
        self.failed_launch(True)

    def cli(self, root, *extra):
        runner = root/'bench/runner/run.py'; runner.parent.mkdir(parents=True)
        shutil.copyfile(ROOT/'bench/runner/run.py', runner)
        profiles = root/'bench/workloads'; profiles.mkdir()
        shutil.copyfile(ROOT/'bench/workloads/recovery-final-v2.json', profiles/'recovery-final-v2.json')
        # Exercise the actual __main__ parser/dispatch in a clean scratch repo.
        # Removing tools guarantees fail-fast before any service or load starts.
        return subprocess.run([sys.executable, str(runner), '--profile', 'recovery-final-v2',
                               '--run-id', 'cli-test', '--pair', 'e3v2t1', *extra],
                              env={**os.environ, 'PATH': str(root/'no-tools')},
                              capture_output=True, text=True, timeout=10)

    def test_real_cli_dispatches_v2_for_both_backends_before_tool_gate(self):
        for variant in ['typescript', 'rust']:
            with self.subTest(variant=variant), tempfile.TemporaryDirectory() as temp:
                root = Path(temp); result = self.cli(root, '--variant', variant)
                self.assertEqual(result.returncode, 1, result.stderr)
                manifest = json.loads((root/'results/raw/cli-test/manifest.json').read_text())
                self.assertEqual(manifest['profile']['name'], 'recovery-final-v2')
                self.assertEqual(manifest['status'], 'invalid')
                self.assertEqual(manifest['validity']['reasons'], ['RuntimeError: Missing prerequisite: node'])

    def test_real_cli_rejects_constant_rate_options_for_v2(self):
        for args in [('--rate', '50'), ('--capacity',), ('--calibration',)]:
            with self.subTest(args=args), tempfile.TemporaryDirectory() as temp:
                root = Path(temp); result = self.cli(root, *args)
                self.assertEqual(result.returncode, 2)
                self.assertIn('require constant-rate profiles', result.stderr)
                self.assertFalse((root/'results/raw').exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
