#!/bin/bash
# Run as root on the dedicated VM after uploading the three artifacts.
set -euo pipefail
if [ "$EUID" -ne 0 ] || [ "$#" -ne 3 ]; then
  printf 'Usage: sudo bash install_runtime.sh IMAGE CODE_ARCHIVE STATE_ARCHIVE\n' >&2
  exit 1
fi
image=$(realpath "$1")
code=$(realpath "$2")
snapshot=$(realpath "$3")
destination=/opt/trek-osaka
test -f "$destination/host-ready"
test ! -e "$destination/state"
printf '%s  %s\n' 2556bb4e0275c432f9d584bc4a059abfee58ff9c68d300d0e2775fb5b856f3ee "$image" | sha256sum -c -
staging=$(mktemp -d /opt/trek-migration.XXXXXXXX)
trap 'printf "Migration staging preserved at %s\n" "$staging"' EXIT
tar -xzf "$code" -C "$staging"
mkdir -m 0700 "$staging/snapshot"
tar -xzf "$snapshot" -C "$staging/snapshot"
python3 - "$staging/snapshot" <<'PY'
import hashlib, json, pathlib, sqlite3, sys
root = pathlib.Path(sys.argv[1])
manifest = json.loads((root / 'manifest.json').read_text())
for name, expected in manifest['sha256'].items():
    path = root / name
    assert path.resolve().is_relative_to(root.resolve()), 'Invalid manifest path'
    assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, 'Snapshot hash mismatch'
with sqlite3.connect(f'file:{root}/state/data/travel.db?mode=ro', uri=True) as db:
    assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
    for table, expected in manifest['table_counts'].items():
        quoted = table.replace('"', '""')
        assert db.execute(f'SELECT COUNT(*) FROM "{quoted}"').fetchone()[0] == expected, 'Table count mismatch'
for name in ('.encryption_key', '.jwt_secret'):
    assert (root / 'state/data' / name).stat().st_size > 0, 'Missing persisted key'
assert 'ADMIN_PASSWORD=' not in (root / '.env.runtime').read_text()
print(f"Snapshot verified: {len(manifest['table_counts'])} tables, {len(manifest['sha256'])} files")
PY
docker load -i "$image"
test "$(docker image inspect trek-osaka:5.1.0-gcp --format '{{.Architecture}}')" = amd64
install -m 0600 "$staging/gcp-osaka/compose.yaml" "$staging/gcp-osaka/compose.edge.yaml" "$staging/gcp-osaka/Caddyfile" "$destination/"
install -m 0600 "$staging/snapshot/.env.runtime" "$staging/snapshot/manifest.json" "$destination/"
cp -a "$staging/snapshot/state" "$destination/state"
# Docker Desktop bind mounts can hide host UID differences. On a native Linux
# host, the official image's node user (UID/GID 1000) must own the private state.
chown -R 1000:1000 "$destination/state"
chmod 0700 "$destination"
cd "$destination"
docker compose config --quiet
docker compose up -d
printf 'Private runtime started. Check health and data before enabling HTTPS.\n'
