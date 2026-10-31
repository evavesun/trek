#!/usr/bin/env python3
"""Create a private migration snapshot without copying an active SQLite WAL."""
import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
from datetime import datetime, timezone


def package_state(source: Path, destination: Path) -> dict:
    source = source.resolve(strict=True)
    destination = destination.absolute()
    if destination.exists():
        raise ValueError('Destination exists; choose a new snapshot directory.')
    if source == destination or source in destination.parents:
        raise ValueError('Snapshot must be outside the source tree.')
    database = source / 'state/data/travel.db'
    if not database.is_file():
        raise ValueError('Source database is missing.')
    # Only these environment secrets travel; the original bootstrap password
    # and local HTTP settings are deliberately absent from the runtime env.
    secrets = {}
    for line in (source / '.env.local').read_text().splitlines():
        key, sep, value = line.partition('=')
        if sep and key in {'ENCRYPTION_KEY', 'PLACES_API_KEY'}:
            if not re.fullmatch(r'[A-Za-z0-9_-]+', value):
                raise ValueError(f'Unsupported environment encoding for {key}.')
            secrets[key] = value
    saved_key = source / 'state/data/.encryption_key'
    if not saved_key.is_file():
        raise ValueError('Stored encryption key is missing; do not generate a replacement.')
    if secrets.get('ENCRYPTION_KEY', saved_key.read_text().strip()) != saved_key.read_text().strip():
        raise ValueError('Environment and stored encryption keys differ.')
    destination.mkdir(mode=0o700, parents=True)
    os.chmod(destination, 0o700)
    data = destination / 'state/data'
    data.mkdir(parents=True, mode=0o700)
    uploads = destination / 'state/uploads'
    uploads.mkdir(parents=True, mode=0o700)
    for root, target, excluded in (
        (source / 'state/data', data, {'logs', 'backups', 'travel.db', 'travel.db-wal', 'travel.db-shm'}),
        (source / 'state/uploads', uploads, set()),
    ):
        for item in sorted(root.rglob('*')):
            relative = item.relative_to(root)
            if any(part in excluded for part in relative.parts):
                continue
            if item.is_symlink():
                raise ValueError('Symlink in runtime state; inspect before migration.')
            output = target / relative
            if item.is_dir():
                output.mkdir(parents=True, exist_ok=True, mode=0o700)
            elif item.is_file():
                output.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                shutil.copyfile(item, output)
                os.chmod(output, 0o600)
    with closing(sqlite3.connect(database.as_uri() + '?mode=ro', uri=True)) as reader:
        with closing(sqlite3.connect(data / 'travel.db')) as writer:
            reader.backup(writer)
            # Backup inherits the source's WAL mode. Finish as one standalone
            # file and close before hashing; sqlite's context manager only
            # commits/rolls back, it does not close the connection.
            writer.execute('PRAGMA journal_mode=DELETE')
            if writer.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                raise ValueError('SQLite integrity check failed.')
            tables = [r[0] for r in writer.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
            counts = {name: writer.execute('SELECT COUNT(*) FROM "' + name.replace('"', '""') + '"').fetchone()[0] for name in tables}
    os.chmod(data / 'travel.db', 0o600)
    env = destination / '.env.runtime'
    env.write_text(''.join(f'{key}={value}\n' for key, value in sorted(secrets.items())))
    os.chmod(env, 0o600)
    files = {
        str(item.relative_to(destination)): hashlib.sha256(item.read_bytes()).hexdigest()
        for item in sorted(destination.rglob('*')) if item.is_file()
    }
    manifest = {'created_at': datetime.now(timezone.utc).isoformat(), 'sqlite_integrity': 'ok', 'table_counts': counts, 'sha256': files}
    manifest_path = destination / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    os.chmod(manifest_path, 0o600)
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parents[1] / 'local-osaka')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    manifest = package_state(args.source, args.output)
    print(f"Private snapshot ready: integrity={manifest['sqlite_integrity']}, tables={len(manifest['table_counts'])}, files={len(manifest['sha256'])}")
