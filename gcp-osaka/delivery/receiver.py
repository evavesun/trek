#!/usr/bin/python3
"""TREK delivery gateway. HTTP runs as a user without Docker access."""
import fcntl
import hashlib
import http.client
import http.server
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path('/opt/trek-osaka')
BASE = ROOT / 'delivery'
STORE = BASE / 'releases'
PROXY = 'trek-osaka-gcp-proxy-1'
APP = 'trek-osaka-gcp-app-1'
STAGE = 'trek-preview'
HOST = 'stage.35.212.151.32.sslip.io'
ISSUER = 'https://token.actions.githubusercontent.com'
REPO = 'evavesun/trek'
REPO_ID = 1441008186
OWNER_ID = 13845919
OWNER_ENV = 'production-owner'
MAX = 180 * 1024 * 1024
LOCK = '303a329b938871c887e1783cb20dcee2665f55e68343e472f907fc6f33774a11'
PREVIOUS_LOCK = '266e86c1255c2e33d587e94117eb4afd36bc6662d1811c2982b913b0a5d23b05'
LEGACY_LOCK = '7d706cd18469479ee69844025cb29a8de6a046c36fdbf22be0a33ff1e7bde263'


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def authorize(c, target):
    require(target in ('staging', 'production'), 'target')
    ref = c['ref']
    require(c['repository_id'] == str(REPO_ID) and c['repository_owner_id'] == str(OWNER_ID)
            and c['repository'] == REPO
            and c['workflow_ref'] == REPO + '/.github/workflows/trek-delivery.yml@' + ref
            and c['workflow_sha'] == c['sha'] and ref.startswith('refs/heads/')
            and c['event_name'] in ('push', 'workflow_dispatch'), 'workflow')
    require(re.fullmatch('[0-9a-f]{40}', c['sha'])
            and re.fullmatch('[0-9]{1,20}', c['run_id'])
            and re.fullmatch('[0-9]{1,6}', c['run_attempt']), 'identifier')
    if target == 'production':
        require(ref == 'refs/heads/main' and c['event_name'] == 'push', 'production ref')
        require(c['environment'] == 'production' or
                (c['environment'] == OWNER_ENV and c['run_attempt'] == '1'), 'production environment')
    else:
        require(c['environment'] == 'staging', 'staging environment')
    return c['run_id'] + '-' + c['run_attempt'] + '-' + c['sha']


def github_json(endpoint):
    # Public metadata only. No repository token is installed on the host.
    req = urllib.request.Request('https://api.github.com/repos/' + REPO + '/' + endpoint,
                                 headers={'Accept': 'application/vnd.github+json',
                                          'User-Agent': 'trek-delivery'})
    with urllib.request.urlopen(req, timeout=10) as response:
        return json.load(response)


def owner_merged(sha):
    """Only an exact, unambiguous merge by the owner qualifies. Fail closed to manual review."""
    try:
        pulls = github_json('commits/' + sha + '/pulls?per_page=2')
        if not isinstance(pulls, list) or len(pulls) != 1:
            return False
        number = pulls[0]['number']
        if type(number) is not int or number < 1:
            return False
        pr = github_json('pulls/' + str(number))
        return (pr['number'] == number and pr['merged'] is True
                and pr['base']['repo']['id'] == REPO_ID and pr['base']['ref'] == 'main'
                and pr['merge_commit_sha'] == sha and pr['merged_by']['id'] == OWNER_ID)
    except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError):
        return False


def record_main_release(claims, path):
    if claims['event_name'] != 'push' or claims['ref'] != 'refs/heads/main':
        return False
    (path / 'main-passed').touch()
    if claims['run_attempt'] != '1' or not owner_merged(claims['sha']):
        return False
    # Outside the uploaded trees and all container mounts. The release directory
    # binds this receipt to the verified run ID, attempt and exact commit.
    (path / 'owner-merged').touch(exist_ok=False)
    return True


def verify(token, target):
    import jwt
    # Use the issuer's fixed JWKS URL. Never follow key URLs supplied by a JWT.
    require(len(token) <= 12000 and token.count('.') == 2, 'bearer')
    head = jwt.get_unverified_header(token)
    require(head['alg'] == 'RS256' and isinstance(head['kid'], str), 'algorithm')
    with urllib.request.urlopen(ISSUER + '/.well-known/jwks', timeout=12) as response:
        keys = json.load(response)['keys']
    key = next(k for k in keys if k['kid'] == head['kid'] and k['kty'] == 'RSA')
    claims = jwt.decode(token, jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(key)),
                        algorithms=['RS256'], audience='trek-' + target, issuer=ISSUER,
                        options={'require': ['exp', 'iat', 'nbf', 'iss', 'aud']})
    return claims, authorize(claims, target)


def unpack(stream, dest, sha):
    # No tar.extract, modes, ownership, links, devices or paths outside the three trees.
    size = 0
    with tarfile.open(fileobj=stream, mode='r|gz') as archive:
        for count, entry in enumerate(archive):
            path = entry.name
            require(count < 25000 and len(path) < 400 and entry.size >= 0, 'archive limits')
            require(all(s not in ('', '.', '..') for s in path.split('/'))
                    and '\\' not in path and not any(ord(x) < 32 for x in path), 'unsafe path')
            allowed = ('client/dist', 'server/dist', 'shared/dist')
            require(path == 'package-lock.json' or any(path == p or path.startswith(p + '/') for p in allowed), 'outside bundle')
            if entry.isdir():
                continue
            size += entry.size
            require(entry.isfile() and not entry.issparse() and size <= 420 * 1024 * 1024, 'invalid member')
            out = dest / path
            out.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
            with out.open('xb') as f:
                shutil.copyfileobj(archive.extractfile(entry), f, length=65536)
            out.chmod(0o644)
    for name in ('client/dist/index.html', 'server/dist/index.js', 'shared/dist/index.cjs'):
        require((dest / name).stat().st_size > 0, 'incomplete bundle')
    lock = dest / 'package-lock.json'
    require(lock.stat().st_size < 2_000_000 and hashlib.sha256(lock.read_bytes()).hexdigest() == LOCK,
            'runtime dependencies changed')
    (dest / 'VERSION').write_text('5.1.0+git.' + sha + '\n')
    (dest / 'VERSION').chmod(0o644)


def run(*args, timeout=120):
    return subprocess.run(args, check=True, timeout=timeout, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True).stdout.strip()


def docker(*args, **kwargs):
    return run('docker', *args, **kwargs)


def ready(name, path):
    for _ in range(52):
        try:
            docker('exec', name, 'wget', '-q', '-T', '3', '-O', '/dev/null',
                   'http://127.0.0.1:3000/api/health/ready', timeout=6)
            if docker('exec', name, 'cat', '/app/server/VERSION') == (path / 'VERSION').read_text().strip():
                return
        except (subprocess.SubprocessError, OSError):
            pass
        time.sleep(3)
    raise RuntimeError('health check failed')


def mounts(path):
    digest = hashlib.sha256((path / 'package-lock.json').read_bytes()).hexdigest()
    # Only pre-upgrade releases can roll back to the dependencies in the base image.
    require(digest in (LOCK, PREVIOUS_LOCK, LEGACY_LOCK), 'unrecognised release')
    deps = BASE / 'deps' / digest
    extra = []
    if digest != LEGACY_LOCK:
        for prefix in ('', 'server/', 'shared/'):
            for entry in ('node_modules', 'package.json'):
                source = deps / (prefix + entry)
                require(source.is_dir() if entry == 'node_modules' else source.is_file(), 'missing runtime')
                extra.append(str(source) + ':/app/' + prefix + entry + ':ro')
    return extra + [str(path / source) + ':/app/' + destination + ':ro' for source, destination in
            [('server/dist', 'server/dist'), ('shared/dist', 'shared/dist'),
             ('client/dist', 'server/public'), ('VERSION', 'server/VERSION')]]


def preview(path):
    # No host data, cloud credentials, external network, root or Docker socket.
    volumes = mounts(path)
    if docker('ps', '-aq', '--filter', 'name=^/' + STAGE + '$'):
        docker('rm', '-f', STAGE)
    args = ['run', '-d', '--name', STAGE, '--restart', 'unless-stopped',
            '--network', 'trek-preview-net', '--user', '1000:1000', '--read-only',
            '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
            '--memory', '320m', '--memory-swap', '640m', '--cpus', '0.45',
            '--pids-limit', '90', '--log-opt', 'max-size=2m', '--log-opt', 'max-file=2',
            '--tmpfs', '/app/data:rw,noexec,nosuid,size=48m,uid=1000,gid=1000',
            '--tmpfs', '/app/uploads:rw,noexec,nosuid,size=16m,uid=1000,gid=1000',
            '--tmpfs', '/tmp:rw,noexec,nosuid,size=32m', '--workdir', '/app/server']
    for value in ('NODE_ENV=production', 'NODE_OPTIONS=--max-old-space-size=192',
                  'PORT=3000', 'DEFAULT_LANGUAGE=zh-TW', 'TRUST_PROXY=1', 'COOKIE_SECURE=true',
                  'DEMO_MODE=true', 'DEMO_ADMIN_PASS=' + secrets.token_urlsafe(32),
                  'APP_URL=https://' + HOST, 'ALLOWED_ORIGINS=https://' + HOST):
        args.extend(['-e', value])
    for mount in volumes:
        args.extend(['-v', mount])
    args.extend([(BASE / 'image').read_text().strip(), 'node', '--require', 'tsconfig-paths/register', 'dist/index.js'])
    docker(*args)
    ready(STAGE, path)


def compose(*args):
    docker('compose', '-f', str(ROOT / 'compose.yaml'), '-f', str(ROOT / 'compose.edge.yaml'),
           '-f', str(ROOT / 'compose.frontend.yaml'), *args, timeout=180)


def atomic(file, contents):
    temp = file.with_suffix('.next')
    temp.write_text(contents)
    temp.replace(file)


def promote(path):
    # Refuse stale approvals and untested archives. Stop writers before backup.
    with urllib.request.urlopen('https://api.github.com/repos/' + REPO + '/git/ref/heads/main', timeout=15) as r:
        require(json.load(r)['object']['sha'] == path.name.split('-')[-1], 'stale main')
    require((path / 'main-passed').exists(), 'no staging receipt')
    require(not (path / 'promoted').exists(), 'already promoted')
    require(hashlib.sha256((path / 'package-lock.json').read_bytes()).hexdigest() == LOCK, 'stale runtime')
    cfg = ROOT / 'compose.frontend.yaml'
    old = cfg.read_text()
    require(shutil.disk_usage(ROOT).free > 3 * 1024 ** 3, 'low disk')
    backup = ROOT / 'upgrade-backups' / ('ci-' + path.name)
    backup.mkdir(mode=0o700)
    (backup / cfg.name).write_text(old)
    data = ROOT / 'state' / 'data'
    uploads = ROOT / 'state' / 'uploads'
    require((data / 'travel.db').is_file() and uploads.is_dir(), 'unexpected layout')
    needed = int(run('du', '-sb', str(data)).split()[0]) + int(run('du', '-sb', str(uploads)).split()[0])
    require(shutil.disk_usage(ROOT).free > needed + 2 * 1024 ** 3, 'backup capacity')
    image = (BASE / 'image').read_text().strip()
    new = json.dumps({'services': {'app': {'image': image, 'pull_policy': 'never',
                      'platform': 'linux/amd64', 'volumes': mounts(path)}}})
    compose('stop', 'app')
    complete = False
    try:
        for folder in (data, uploads):
            run('cp', '-a', '--reflink=auto', str(folder), str(backup / folder.name), timeout=150)
        complete = True
        atomic(cfg, new)
        compose('config', '--quiet')
        compose('up', '-d', '--no-deps', 'app')
        ready(APP, path)
        run('curl', '-fsS', '--max-time', '15', 'https://trek-osaka.evavesun.workers.dev/api/health')
        (path / 'promoted').touch()
    except Exception:
        atomic(cfg, old)
        if complete:
            compose('stop', 'app')
            for folder in (data, uploads):
                folder.rename(backup / ('failed-' + folder.name))
                (backup / folder.name).rename(folder)
        compose('up', '-d', '--no-deps', 'app')
        raise


def apply(stream):
    target, token = stream.readline(13000).decode('ascii').strip().split(' ')
    claims, name = verify(token, target)
    with (BASE / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        path = STORE / name
        if target == 'production':
            if claims['environment'] == OWNER_ENV:
                require((path / 'owner-merged').is_file(), 'no owner merge receipt')
            return promote(path)
        require(not path.exists(), 'replay')
        require(shutil.disk_usage(ROOT).free > 3 * 1024 ** 3, 'low disk')
        active = BASE / 'active'
        old = (STORE / active.read_text().strip()) if active.exists() else None
        with tempfile.TemporaryDirectory(dir=BASE) as tmp:
            unpack(stream, Path(tmp), claims['sha'])
            Path(tmp).rename(path)
        try:
            preview(path)
        except Exception:
            if old:
                preview(old)
            elif docker('ps', '-aq', '--filter', 'name=^/' + STAGE + '$'):
                docker('rm', '-f', STAGE)
            raise
        atomic(active, name)
        automatic = record_main_release(claims, path)
        # Keep current preview, most recent approved builds and pending main artifacts.
        others = sorted((p for p in STORE.iterdir() if p != path and p.is_dir()),
                        key=lambda p: p.stat().st_mtime, reverse=True)
        for p in others[2:]:
            if (p / 'promoted').exists() or ((p / 'main-passed').exists() and time.time()-p.stat().st_mtime < 86400 * 5):
                continue
            if re.fullmatch(r'[0-9]+-[0-9]+-[0-9a-f]{40}', p.name):
                shutil.rmtree(p)
        return automatic


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        self.connection.settimeout(100)
        try:
            target = self.path.removeprefix('/_delivery/')
            token = self.headers['Authorization'].removeprefix('Bearer ')
            size = int(self.headers['Content-Length'])
            require((target == 'production' and size == 0) or (target == 'staging' and 0 < size <= MAX), 'size')
            claims, name = verify(token, target)
        except Exception:
            self.send_error(403)
            return
        try:
            with tempfile.TemporaryFile() as f:
                f.write((target + ' ' + token + '\n').encode('ascii'))
                while size:
                    data = self.rfile.read(min(size, 65536))
                    require(data, 'short request')
                    f.write(data)
                    size -= len(data)
                f.seek(0)
                result = subprocess.run(
                    ['sudo', '-n', '/usr/bin/python3', '-I', '/usr/local/lib/trek-delivery/receiver.py', 'apply'],
                    stdin=f, stdout=subprocess.PIPE, check=True, timeout=510)
            self.send_response(200)
            self.end_headers()
            suffix = ' owner-merged' if target == 'staging' and result.stdout == b'owner-merged\n' else ''
            self.wfile.write(('Healthy ' + target + ' ' + name + suffix + '\n').encode('ascii'))
        except Exception:
            self.send_error(502, 'Deployment failed; check the delivery service journal')


if __name__ == '__main__':
    if sys.argv[1:] == ['apply'] and os.geteuid() == 0:
        os.umask(0o022)
        if apply(sys.stdin.buffer):
            print('owner-merged')
    elif sys.argv[1:] == ['serve'] and os.geteuid() != 0:
        http.server.HTTPServer(('172.18.0.1', 9831), Handler).serve_forever()
    else:
        raise SystemExit(2)
