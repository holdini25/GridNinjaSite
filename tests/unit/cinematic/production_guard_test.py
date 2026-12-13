"""Private authoring integrity checks. Run directly with Python 3.10 or later."""
from pathlib import Path
import hashlib
import importlib.util
import json
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[3] / 'scripts/cinematic/run.py'
SPEC = importlib.util.spec_from_file_location('cinematic_supervisor', SCRIPT)
supervisor = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(supervisor)


class ProductionGuardTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.master = root / 'assets-source/facility/facility-master.blend'
        self.master.parent.mkdir(parents=True)
        self.master.write_bytes(b'source')
        self.folder = root / 'src/content/cinematic-releases/cinematic-v1'
        self.folder.mkdir(parents=True)
        self.movie = self.folder / 'desktop.mp4'
        self.movie.write_bytes(b'frames')
        self.manifest = self.folder / 'manifest.json'
        self.manifest.write_text(json.dumps({
            'release': 'cinematic-v1', 'source': {'masterSha256': supervisor.digest(self.master)},
            'files': [{'file': self.movie.name, 'bytes': 6, 'sha256': hashlib.sha256(b'frames').hexdigest()}],
        }))
        context = patch.multiple(supervisor, ROOT=root, PARENTS={'cinematic-v1': supervisor.digest(self.manifest)})
        context.start()
        self.addCleanup(context.stop)

    def test_binds_release_bytes_and_master(self):
        self.assertEqual(supervisor.verify_inputs()['masterSha256'], supervisor.digest(self.master))
        for path in [self.movie, self.master, self.manifest]:
            original = path.read_bytes()
            path.write_bytes(bytes(len(original)))
            with self.assertRaises(ValueError):
                supervisor.verify_inputs()
            path.write_bytes(original)

    def test_serializes_and_never_deletes_another_lease(self):
        lock = self.folder / 'render.lock'
        with supervisor.lease(lock, 'first'):
            with self.assertRaises(FileExistsError):
                with supervisor.lease(lock, 'second'):
                    self.fail('Lease already in use')
        self.assertFalse(lock.exists())
        with self.assertRaises(ValueError):
            with supervisor.lease(lock, 'third'):
                lock.unlink()
                lock.write_text('replacement')
        self.assertEqual(lock.read_text(), 'replacement')


if __name__ == '__main__':
    unittest.main()
