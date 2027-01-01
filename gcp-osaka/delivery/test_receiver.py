import hashlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import tarfile
import json
from types import SimpleNamespace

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

    def test_merger_not_pr_author_controls_release(self):
        pr = dict(number=42, base={'repo': {'id': r.REPO_ID}, 'ref': 'main'}, merged=True,
                  merge_commit_sha=self.sha, user={'id': 99}, merged_by={'id': r.OWNER_ID})
        with patch.object(r, 'github_json', side_effect=[[{'number': 42}], pr]) as get:
            self.assertTrue(r.owner_merged(self.sha))
            self.assertEqual([call.args[0] for call in get.call_args_list],
                             ['commits/' + self.sha + '/pulls?per_page=2', 'pulls/42'])
        for change in [dict(user={'id': r.OWNER_ID}, merged_by={'id': 99}),
                       dict(merged_by=None), dict(merged_by={'login': 'evavesun'}),
                       dict(number=43), dict(merged=False), dict(merge_commit_sha='b' * 40),
                       dict(base={'ref': 'dev', 'repo': {'id': r.REPO_ID}}),
                       dict(base={'ref': 'main', 'repo': {'id': 123}})]:
            with self.subTest(change=change), patch.object(
                    r, 'github_json', side_effect=[[{'number': 42}], dict(pr, **change)]):
                self.assertFalse(r.owner_merged(self.sha))

    def test_unknown_or_ambiguous_merger_needs_review(self):
        for response in [[], [{'number': 1}, {'number': 2}], {}, [None],
                         [{'number': '1'}], TimeoutError(), ValueError()]:
            with self.subTest(response=response), patch.object(r, 'github_json', side_effect=[response]):
                self.assertFalse(r.owner_merged(self.sha))

    def test_first_main_push_only(self):
        automatic = dict(self.claims, environment=r.OWNER_ENV, run_attempt='1')
        self.assertEqual(r.authorize(automatic, 'production'), '12-1-' + self.sha)
        for change in [dict(run_attempt='2'), dict(event_name='workflow_dispatch'),
                       dict(environment='staging'), dict(environment='production-other')]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                r.authorize(dict(automatic, **change), 'production')
        with self.assertRaises(ValueError):
            r.authorize(automatic, 'staging')
        self.branch('feature/change')
        with self.assertRaises(ValueError):
            r.authorize(dict(self.claims, environment=r.OWNER_ENV, run_attempt='1'), 'production')

    def test_main_receipt_only_after_verified_merge(self):
        for change, passed, lookup, auto in [
                (dict(ref='refs/heads/feature'), False, False, False),
                (dict(event_name='workflow_dispatch'), False, False, False),
                (dict(run_attempt='2'), True, False, False),
                ({}, True, True, False), ({}, True, True, True)]:
            claims = dict(self.claims, environment='staging', run_attempt='1')
            claims.update(change)
            with self.subTest(claims=claims, auto=auto), tempfile.TemporaryDirectory() as folder, \
                    patch.object(r, 'owner_merged', return_value=auto) as check:
                path = Path(folder)
                self.assertEqual(r.record_main_release(claims, path), auto)
                self.assertEqual(check.called, lookup)
                self.assertEqual((path / 'main-passed').exists(), passed)
                self.assertEqual((path / 'owner-merged').exists(), auto)

    def test_owner_environment_requires_same_staged_receipt(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(r, 'BASE', root))
        self.enterContext(patch.object(r, 'STORE', root))
        promote = self.enterContext(patch.object(r, 'promote'))
        check = self.enterContext(patch.object(r, 'verify'))
        claims = dict(self.claims, environment=r.OWNER_ENV, run_attempt='1')
        name = r.authorize(claims, 'production')
        check.return_value = (claims, name)
        (root / name).mkdir()
        (root / name / 'main-passed').touch()
        other = root / ('13-1-' + self.sha)
        other.mkdir()
        (other / 'owner-merged').touch()
        with self.assertRaisesRegex(ValueError, 'owner merge receipt'):
            r.apply(io.BytesIO(b'production test\n'))
        promote.assert_not_called()
        (root / name / 'owner-merged').touch()
        r.apply(io.BytesIO(b'production test\n'))
        promote.assert_called_once_with(root / name)
        promote.reset_mock()
        check.return_value = (self.claims, r.authorize(self.claims, 'production'))
        r.apply(io.BytesIO(b'production test\n'))
        promote.assert_called_once_with(root / ('12-2-' + self.sha))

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
                    tarfile.TarInfo('client/.env'), tarfile.TarInfo('main-passed'),
                    tarfile.TarInfo('owner-merged'), link]:
            with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
                r.unpack(self.bundle(bad), Path(tmp), self.sha)

    def runtime(self, root, release):
        self.enterContext(patch.object(r, 'BASE', root))
        (release / 'package-lock.json').write_bytes((Path(__file__).resolve().parents[2] / 'package-lock.json').read_bytes())
        for prefix in ('', 'server', 'shared'):
            dep = root / 'deps' / r.LOCK / prefix
            (dep / 'node_modules').mkdir(parents=True)
            (dep / 'package.json').touch()

    def test_runtime_pins_match_workspace(self):
        delivery = Path(__file__).resolve().parent
        root = delivery.parents[1]
        script = (delivery / 'prepare-runtime.sh').read_text().splitlines()
        self.assertEqual(r.LOCK, hashlib.sha256((root / 'package-lock.json').read_bytes()).hexdigest())
        self.assertIn(f'lock={r.LOCK}', script)
        self.assertIn('$lock  package-lock.json', script)
        for name in ('package.json', 'server/package.json', 'shared/package.json'):
            digest = hashlib.sha256((root / name).read_bytes()).hexdigest()
            self.assertIn(f'{digest}  {name}', script)

    def test_runtime_is_pinned_and_read_only(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.runtime(root, root)
        volumes = r.mounts(root)
        for prefix in ('', 'server/', 'shared/'):
            self.assertIn(str(root / 'deps' / r.LOCK / prefix / 'node_modules') + ':/app/' + prefix + 'node_modules:ro', volumes)
        (root / 'deps' / r.LOCK / 'node_modules').rmdir()
        with self.assertRaisesRegex(ValueError, 'missing runtime'), patch.object(r, 'docker') as docker:
            r.preview(root)
        docker.assert_not_called()
        (root / 'package-lock.json').write_bytes(b'other')
        with self.assertRaisesRegex(ValueError, 'unrecognised'):
            r.mounts(root)

    def test_previous_overlay_can_restore_preview_but_not_promote(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        release = self.sandbox(root, self.sha)
        (release / 'main-passed').touch()
        with patch.object(r, 'PREVIOUS_LOCK', r.LOCK), patch.object(r, 'LOCK', 'f' * 64):
            self.assertTrue(any('/deps/' + r.PREVIOUS_LOCK in volume for volume in r.mounts(release)))
            with self.assertRaisesRegex(ValueError, 'stale runtime'):
                r.promote(release)
        self.compose.assert_not_called()

    def test_preview_has_no_production_mounts(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.runtime(root, root)
        with patch.object(r, 'docker', return_value='') as d, patch.object(r, 'ready'), patch.object(Path, 'read_text', return_value='image'):
            r.preview(root)
        args = d.call_args.args
        self.assertIn('trek-preview-net', args)
        self.assertIn('1000:1000', args)
        self.assertFalse(any('/state/' in arg or '.env' in arg or 'docker.sock' in arg for arg in args))
        self.assertTrue(all(arg.endswith(':ro') for arg in args if arg.startswith(str(root))))

    def sandbox(self, root, head):
        candidate = root / ('12-2-' + self.sha)
        candidate.mkdir()
        self.runtime(root, candidate)
        (root / 'upgrade-backups').mkdir()
        (root / 'image').write_text('runtime')
        (root / 'compose.frontend.yaml').write_text('original')
        for name in ['data', 'uploads']:
            (root / 'state' / name).mkdir(parents=True)
        (root / 'state/data/travel.db').write_text('original data')
        self.enterContext(patch.object(r, 'ROOT', root))
        self.enterContext(patch.object(r, 'BASE', root))
        self.enterContext(patch.object(r.shutil, 'disk_usage', return_value=SimpleNamespace(free=10**10)))
        self.enterContext(patch.object(r.urllib.request, 'urlopen', return_value=io.BytesIO(
            json.dumps({'object': {'sha': head}}).encode())))
        def local_command(*args, **kwargs):
            if args[0] == 'cp':
                r.shutil.copytree(args[-2], args[-1])
            return '0'
        self.enterContext(patch.object(r, 'run', side_effect=local_command))
        self.compose = self.enterContext(patch.object(r, 'compose'))
        return candidate

    def test_unstaged_main_never_touches_production(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        candidate = self.sandbox(root, self.sha)
        with self.assertRaisesRegex(ValueError, 'staging receipt'):
            r.promote(candidate)
        self.compose.assert_not_called()

    def test_stale_approval_refused(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        candidate = self.sandbox(root, 'b' * 40)
        (candidate / 'main-passed').touch()
        with self.assertRaisesRegex(ValueError, 'stale main'):
            r.promote(candidate)
        self.compose.assert_not_called()

    def test_failed_readiness_restores_data_uploads_and_compose(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        candidate = self.sandbox(root, self.sha)
        (candidate / 'main-passed').touch()
        def failure(*_):
            (root / 'state/data/travel.db').write_text('migrated')
            (root / 'state/uploads/file').touch()
            raise RuntimeError('unhealthy')
        with patch.object(r, 'ready', side_effect=failure), self.assertRaises(RuntimeError):
            r.promote(candidate)
        self.assertEqual((root / 'state/data/travel.db').read_text(), 'original data')
        self.assertFalse((root / 'state/uploads/file').exists())
        self.assertEqual((root / 'compose.frontend.yaml').read_text(), 'original')
        self.assertFalse((candidate / 'promoted').exists())
        self.compose.assert_called_with('up', '-d', '--no-deps', 'app')

    def test_healthy_release_uses_staged_paths(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        candidate = self.sandbox(root, self.sha)
        (candidate / 'main-passed').touch()
        with patch.object(r, 'ready') as health:
            r.promote(candidate)
        health.assert_called_once_with(r.APP, candidate)
        self.assertTrue((candidate / 'promoted').exists())
        self.assertEqual(json.loads((root/'compose.frontend.yaml').read_text())['services']['app']['volumes'], r.mounts(candidate))


if __name__ == '__main__':
    unittest.main()
