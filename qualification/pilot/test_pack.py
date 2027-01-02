import hashlib
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

from pack import build, sha, verify_crate


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.cache = Path(temp.name)
        registry = self.cache / 'registry'
        registry.mkdir()
        self.path = registry / 'demo-1.crate'
        with tarfile.open(self.path, 'w:gz') as archive:
            for name in ['src/lib.rs', '.gitignore']:
                item = tarfile.TarInfo('demo-1/' + name)
                item.size = 4
                archive.addfile(item, io.BytesIO(b'test'))
        self.pin = hashlib.sha256(self.path.read_bytes()).hexdigest()

    def test_locked_archive_matches(self):
        verify_crate(self.cache, 'demo-1', self.pin, {'src/lib.rs': sha(b'test')})

    def test_corrupt_registry_archive(self):
        self.path.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'changed locked archive'):
            verify_crate(self.cache, 'demo-1', self.pin, {'src/lib.rs': sha(b'test')})

    def test_rehashed_modified_vendor_cache(self):
        with self.assertRaisesRegex(ValueError, 'differs from locked archive'):
            verify_crate(self.cache, 'demo-1', self.pin, {'src/lib.rs': sha(b'changed')})

    def test_omitted_source(self):
        with self.assertRaisesRegex(ValueError, 'differs from locked archive'):
            verify_crate(self.cache, 'demo-1', self.pin, {})

    def test_no_overwrite(self):
        with self.assertRaisesRegex(ValueError, 'new kit directory'):
            build(self.cache, self.cache, True)

    def test_unreviewed_npm_input(self):
        (self.cache / 'rustbucket-migration-0.15.0.tgz').write_bytes(b'wrong')
        destination = self.cache / 'new'
        with self.assertRaisesRegex(ValueError, 'differs from the reviewed release'):
            build(self.cache, destination, True)
        self.assertFalse(destination.exists())


if __name__ == '__main__':
    unittest.main()
