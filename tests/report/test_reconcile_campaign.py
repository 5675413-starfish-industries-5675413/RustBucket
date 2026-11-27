"""Synthetic interruption cases; no fabricated performance observations."""
import copy
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('reconcile', ROOT/'scripts/reconcile-campaign.py')
r = importlib.util.module_from_spec(spec); spec.loader.exec_module(r)


class ReconcileTests(unittest.TestCase):
    def setUp(self):
        self.schedule = r.schedule({'equalLoad': [{'profile':'synthetic','rate':20}], 'repetitions':5}, 'test')
        self.recorded = copy.deepcopy(self.schedule[:4])
        for row in self.recorded:
            row.update(status='valid', exitCode=0)

    def test_exact_prefix_preserves_reverse_order_and_next_trial(self):
        self.assertEqual([x['variant'] for x in self.schedule[:4]], ['typescript','rust','rust','typescript'])
        pending = r.check_prefix(self.recorded, self.schedule)
        self.assertEqual(len(pending), 6)
        self.assertEqual(pending[0]['pair'], 'e1c1t3')

    def test_only_last_controller_entry_can_lack_completion(self):
        self.recorded[-1]['status'] = 'incomplete'
        self.assertEqual(len(r.check_prefix(self.recorded,self.schedule)),6)
        self.recorded[0]['status'] = 'incomplete'
        with self.assertRaisesRegex(ValueError, 'Only the final'):
            r.check_prefix(self.recorded,self.schedule)

    def test_failed_measurement_cannot_be_skipped_or_retried(self):
        self.recorded[-1].update(status='invalid',exitCode=1)
        with self.assertRaisesRegex(ValueError, 'Failed trial'):
            r.check_prefix(self.recorded,self.schedule)

    def test_reordered_or_modified_commands_fail(self):
        for key in ['label','variant','command']:
            rows = copy.deepcopy(self.recorded); rows[1][key] = 'changed'
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'frozen schedule'):
                r.check_prefix(rows,self.schedule)

    def test_duplicate_and_empty_prefixes_fail(self):
        self.recorded[1] = copy.deepcopy(self.recorded[0])
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            r.check_prefix(self.recorded,self.schedule)
        with self.assertRaisesRegex(ValueError, 'nonempty'):
            r.check_prefix([],self.schedule)


if __name__ == '__main__':
    unittest.main(verbosity=2)
