import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import tarfile

import receiver as r


class DeliveryTests(unittest.TestCase):
    def setUp(self):
        self.sha = 'a' * 40
        self.claims = dict(repository=r.REPO, repository_id='1441008186',
                           repository_owner_id='13845919', event_name='push',
                           sha=self.sha, workflow_sha=self.sha, environment='production',
                           run_id='12', run_attempt='2')
        self.branch('main')

    def branch(self, name):
        self.claims['ref'] = 'refs/heads/' + name
        self.claims['workflow_ref'] = r.REPO + '/.github/workflows/trek-delivery.yml@' + self.claims['ref']

    def test_promotion_matches_staged_identity(self):
        self.assertEqual(r.authorize(self.claims, 'production'),
                         r.authorize(dict(self.claims, environment='staging'), 'staging'))

    def test_feature_can_only_stage(self):
        self.branch('feature/ui')
        with self.assertRaises(ValueError):
            r.authorize(self.claims, 'production')
        self.assertTrue(r.authorize(dict(self.claims, environment='staging'), 'staging'))

    def test_wrong_identity_or_event(self):
        for change in [dict(repository_id='1'), dict(repository_owner_id='22'), dict(event_name='pull_request'),
                       dict(workflow_ref='something else'), dict(workflow_sha='b'*40), dict(run_id='../x'),
                       dict(environment='staging'), dict(event_name='workflow_dispatch')]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                r.authorize(dict(self.claims, **change), 'production')

    def bundle(self, extra=None):
        data = io.BytesIO()
        with tarfile.open(fileobj=data, mode='w:gz') as a:
            for name in ['client/dist/index.html', 'server/dist/index.js', 'shared/dist/index.cjs', 'package-lock.json']:
                content = (Path(__file__).resolve().parents[2] / name).read_bytes() if name == 'package-lock.json' else b'ok'
                member = tarfile.TarInfo(name)
                member.size = len(content)
                a.addfile(member, io.BytesIO(content))
            if extra:
                a.addfile(extra)
        data.seek(0)
        return data

    def test_bundle_version(self):
        with tempfile.TemporaryDirectory() as tmp:
            r.unpack(self.bundle(), Path(tmp), self.sha)
            self.assertEqual((Path(tmp) / 'VERSION').read_text().strip(), '5.1.0+git.' + self.sha)

    def test_invalid_paths_and_links(self):
        link = tarfile.TarInfo('server/dist/link')
        link.type = tarfile.SYMTYPE
        link.linkname = '/etc'
        for bad in [tarfile.TarInfo('server/dist/../../outside'), tarfile.TarInfo('/tmp/other'),
                    tarfile.TarInfo('client/.env'), tarfile.TarInfo('main-passed'), link]:
            with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
                r.unpack(self.bundle(bad), Path(tmp), self.sha)

    def test_preview_has_no_production_mounts(self):
        with patch.object(r, 'docker', return_value='') as d, patch.object(r, 'ready'), patch.object(Path, 'read_text', return_value='image'):
            r.preview(Path('/build'))
        args = d.call_args.args
        self.assertIn('trek-preview-net', args)
        self.assertIn('1000:1000', args)
        self.assertFalse(any('/state/' in arg or '.env' in arg or 'docker.sock' in arg for arg in args))
        self.assertTrue(all(arg.endswith(':ro') for arg in args if arg.startswith('/build/')))


if __name__ == '__main__':
    unittest.main()
