"""Synthetic audit attack cases; these fixtures are not benchmark evidence."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('audit', ROOT/'scripts/audit-benchmark-evidence.py')
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class EvidenceAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.run = self.root/'synthetic-run'
        self.run.mkdir()
        (self.run/'failure.txt').write_text('generator invalid')
        self.manifest = {'runId': self.run.name, 'status': 'invalid',
                         'scope': 'synthetic-unit-test', 'variant': 'A-typescript',
                         'validity': {'checksPassed': False, 'reasons': ['generator limit']},
                         'artifacts': {'failure.txt': audit.digest(self.run/'failure.txt')}}
        self.save()

    def save(self):
        (self.run/'manifest.json').write_text(json.dumps(self.manifest))

    def test_invalid_artifacts_verified_without_promoting_measurement(self):
        result = audit.review_run(self.run)
        self.assertEqual(result['auditStatus'], 'verified')
        self.assertEqual(result['measurementStatus'], 'invalid')
        self.assertFalse(result['databaseRechecked'])
        self.assertEqual(result['invalidReasons'], ['generator limit'])

    def test_corrupt_missing_and_escaped_artifacts_fail(self):
        (self.run/'failure.txt').write_text('modified')
        with self.assertRaisesRegex(ValueError, 'Artifact changed'):
            audit.review_run(self.run)
        (self.run/'failure.txt').unlink()
        with self.assertRaisesRegex(ValueError, 'Missing or external'):
            audit.review_run(self.run)
        self.manifest['artifacts'] = {'../outside': '0'*64}
        with self.assertRaisesRegex(ValueError, 'Unsafe artifact'):
            audit.check_inventory(self.run, self.manifest)

    def test_external_symlink_is_rejected(self):
        (self.root/'outside').write_text('generator invalid')
        (self.run/'failure.txt').unlink()
        (self.run/'failure.txt').symlink_to(self.root/'outside')
        with self.assertRaisesRegex(ValueError, 'external artifact'):
            audit.review_run(self.run)

    def test_false_valid_status_and_missing_inventory_fail(self):
        self.manifest['status'] = 'valid'
        with self.assertRaisesRegex(ValueError, 'contradicts'):
            audit.check_inventory(self.run, self.manifest)
        self.manifest['validity'] = {'checksPassed': True, 'reasons': []}
        with self.assertRaisesRegex(ValueError, 'required artifact'):
            audit.check_inventory(self.run, self.manifest)

    def test_controller_hash_variant_and_status_must_match(self):
        for expected in [{'manifestSha256': '0'*64}, {'variant': 'rust'}, {'status': 'valid'}]:
            with self.subTest(expected=expected), self.assertRaises(ValueError):
                audit.review_run(self.run, expected)

    def test_duplicate_and_empty_collections_fail(self):
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            audit.collect([self.run, self.run])
        with self.assertRaisesRegex(ValueError, 'No measurement'):
            audit.collect([])

    def test_controller_cannot_reference_parent_path(self):
        controller = self.root/'controller'
        controller.mkdir()
        (controller/'manifest.json').write_text(json.dumps({'status': 'incomplete', 'runs': [{'runId': '../outside'}]}))
        with self.assertRaisesRegex(ValueError, 'Unsafe controller'):
            audit.collect([], controller)


if __name__ == '__main__':
    unittest.main(verbosity=2)
