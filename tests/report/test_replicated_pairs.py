"""Synthetic tests prevent false replication and pooling unmatched experiments."""
import copy
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT/path)
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result


report = load('report', 'scripts/report-replicated-pairs.py')
fixtures = load('fixtures', 'bench/report/test_pair.py')


class ReplicatedPairTests(unittest.TestCase):
    def manifests(self):
        first = list(fixtures.PairTests().manifests())
        for i, m in enumerate(first):
            m.update(runId=f'synthetic-{i}', gitSha=f'sha-{i}', binaryHashes={'binary': f'hash-{i}'},
                     status='valid', validity={'checksPassed': True, 'reasons': []})
        second = copy.deepcopy(first)
        for i, m in enumerate(second):
            m.update(runId=f'synthetic-{i+2}', pair='p002',
                     startedUtc=f'2026-11-15T00:0{4+i*2}:00+00:00',
                     finishedUtc=f'2026-11-15T00:0{5+i*2}:00+00:00')
        return [first, second]

    def test_repeated_pair_cannot_count_as_replication(self):
        manifests = self.manifests()
        report.validate_trials(manifests)
        with self.assertRaisesRegex(ValueError, 'Repeated pair'):
            report.validate_trials([manifests[0], manifests[0]])

    def test_duplicate_run_and_cross_pair_overlap_fail(self):
        manifests = self.manifests()
        manifests[1][0]['runId'] = manifests[0][0]['runId']
        with self.assertRaisesRegex(ValueError, 'Repeated run'):
            report.validate_trials(manifests)
        manifests = self.manifests()
        manifests[1][0]['startedUtc'] = manifests[0][0]['startedUtc']
        manifests[1][0]['finishedUtc'] = manifests[0][0]['finishedUtc']
        with self.assertRaisesRegex(ValueError, 'overlap'):
            report.validate_trials(manifests)

    def test_matched_pair_with_changed_environment_cannot_be_pooled(self):
        for key in ['powerSettings', 'profile', 'runnerFiles', 'scope']:
            manifests = self.manifests()
            for m in manifests[1]:
                m[key] = {'changed': True}
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'Cross-trial'):
                report.validate_trials(manifests)

    def test_variant_binary_change_is_not_a_replication(self):
        manifests = self.manifests()
        manifests[1][1]['binaryHashes'] = {'binary': 'different'}
        with self.assertRaisesRegex(ValueError, 'build changed'):
            report.validate_trials(manifests)

    def test_invalid_measurement_cannot_be_pooled(self):
        manifests = self.manifests()
        manifests[1][1]['status'] = 'invalid'
        with self.assertRaisesRegex(ValueError, 'Invalid measurement'):
            report.validate_trials(manifests)

    def test_statistics_use_independent_trial_values(self):
        rows = [{'variant': 'A', 'metric': 1, 'latency': None},
                {'variant': 'A', 'metric': 9, 'latency': None},
                {'variant': 'B', 'metric': 4, 'latency': 3}]
        stats = report.aggregate(rows)
        self.assertEqual(stats['A']['metric'], {'n': 2, 'median': 5, 'min': 1, 'max': 9})
        self.assertEqual(stats['A']['latency']['n'], 0)
        self.assertIsNone(stats['A']['latency']['median'])
        self.assertEqual(stats['B']['metric']['n'], 1)


if __name__ == '__main__':
    unittest.main(verbosity=2)
