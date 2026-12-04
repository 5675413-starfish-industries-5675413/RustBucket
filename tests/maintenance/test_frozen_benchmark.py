"""Exercise source isolation and refusal paths against real local clones."""
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('frozen', ROOT/'scripts/frozen-benchmark.py')
frozen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(frozen)


class FrozenCheckoutTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.clone = Path(self.temp.name)/'comparison'

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.clone, text=True).strip()

    def test_prepare_is_pinned_and_idempotent(self):
        frozen.prepare(self.clone)
        frozen.prepare(self.clone)
        self.assertEqual(self.git('rev-parse', 'HEAD'), frozen.COMPARISON)
        self.assertEqual(self.git('remote', 'get-url', '--push', 'origin'), 'DISABLED')
        self.assertEqual(self.git('status', '--porcelain'), '')
        self.assertIn('version = "0.1.0"', (self.clone/'services/rust/Cargo.toml').read_text())

    def test_current_checkout_refused_without_changes(self):
        before = subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT)
        with self.assertRaises(RuntimeError):
            frozen.prepare(ROOT)
        self.assertEqual(before, subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT))

    def test_existing_non_repository_preserved(self):
        self.clone.mkdir()
        marker = self.clone/'user-file'
        marker.write_text('keep')
        with self.assertRaises(subprocess.CalledProcessError):
            frozen.prepare(self.clone)
        self.assertEqual(marker.read_text(), 'keep')

    def test_modified_and_staged_sources_refused(self):
        frozen.prepare(self.clone)
        source = self.clone/'Cargo.lock'
        source.write_text(source.read_text()+'\n# changed\n')
        with self.assertRaises(RuntimeError):
            frozen.verify_checkout(self.clone)
        self.git('add', 'Cargo.lock')
        with self.assertRaises(RuntimeError):
            frozen.verify_checkout(self.clone)
        self.assertTrue(source.read_text().endswith('# changed\n'))

    def test_new_source_refused_but_results_allowed(self):
        frozen.prepare(self.clone)
        (self.clone/'work').mkdir()
        (self.clone/'work/result.json').write_text('{}')
        frozen.verify_checkout(self.clone)
        (self.clone/'services/rust/src/unreviewed.rs').write_text('// changed')
        with self.assertRaises(RuntimeError):
            frozen.verify_checkout(self.clone)

    def test_moved_tag_refused(self):
        frozen.prepare(self.clone)
        self.git('update-ref', 'refs/tags/baseline/rust-equivalent-v1', frozen.COMPARISON)
        with self.assertRaisesRegex(RuntimeError, 'tag changed'):
            frozen.verify_checkout(self.clone)

    def test_wrong_revision_refused(self):
        frozen.prepare(self.clone)
        self.git('checkout', '--detach', frozen.BASELINES['baseline/rust-equivalent-v1'])
        with self.assertRaisesRegex(RuntimeError, 'fixed reviewed revision'):
            frozen.verify_checkout(self.clone)

    def test_build_failure_cannot_produce_evidence(self):
        frozen.prepare(self.clone)
        from argparse import Namespace
        original = frozen.command

        def fail_build(args, cwd, capture=False):
            if args[0].endswith('/.venv/bin/python'):
                raise subprocess.CalledProcessError(1, args)
            return original(args, cwd, capture)

        with patch.object(frozen, 'command', side_effect=fail_build):
            with self.assertRaises(subprocess.CalledProcessError):
                frozen.run(Namespace(action='build', checkout=self.clone))
        self.assertFalse(list(self.clone.glob('work/frozen-build-*.json')))


if __name__ == '__main__':
    unittest.main(verbosity=2)
