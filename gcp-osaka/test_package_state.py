import importlib.util
import os
import hashlib
from pathlib import Path
import sqlite3
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('package_state', Path(__file__).with_name('package_state.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class MigrationSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / 'source'
        self.data = self.source / 'state/data'
        self.data.mkdir(parents=True)
        uploads = self.source / 'state/uploads'
        uploads.mkdir()
        (uploads / 'reference.txt').write_text('fixture attachment')
        (self.source / '.env.local').write_text('ENCRYPTION_KEY=fixture-key\nPLACES_API_KEY=fixture-api\nADMIN_PASSWORD=must-not-migrate\n')
        (self.data / '.encryption_key').write_text('fixture-key')
        (self.data / '.jwt_secret').write_text('fixture-session')
        self.db = sqlite3.connect(self.data / 'travel.db')
        self.addCleanup(self.db.close)
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.execute('CREATE TABLE places(id INTEGER PRIMARY KEY, name TEXT)')
        self.db.execute("INSERT INTO places(name) VALUES ('fixture')")
        self.db.commit()

    def test_live_wal_snapshot_and_original_keys_are_preserved_without_bootstrap_password(self):
        output = self.root / 'snapshot'
        manifest = module.package_state(self.source, output)
        self.assertEqual(manifest['table_counts']['places'], 1)
        self.assertEqual(manifest['sqlite_integrity'], 'ok')
        self.assertEqual((output / 'state/data/.encryption_key').read_text(), 'fixture-key')
        self.assertEqual((output / 'state/data/.jwt_secret').read_text(), 'fixture-session')
        self.assertNotIn('ADMIN_PASSWORD', (output / '.env.runtime').read_text())
        self.assertFalse((output / 'state/data/travel.db-wal').exists())
        self.assertIn('state/uploads/reference.txt', manifest['sha256'])
        for path, checksum in manifest['sha256'].items():
            self.assertEqual(hashlib.sha256((output / path).read_bytes()).hexdigest(), checksum)
        self.assertEqual(os.stat(output / '.env.runtime').st_mode & 0o777, 0o600)

    def test_mismatched_key_refuses_before_creating_output(self):
        (self.data / '.encryption_key').write_text('different-key')
        output = self.root / 'refused'
        with self.assertRaisesRegex(ValueError, 'keys differ'):
            module.package_state(self.source, output)
        self.assertFalse(output.exists())

    def test_existing_snapshot_is_never_overwritten(self):
        output = self.root / 'existing'
        output.mkdir()
        with self.assertRaisesRegex(ValueError, 'Destination exists'):
            module.package_state(self.source, output)


if __name__ == '__main__':
    unittest.main()
