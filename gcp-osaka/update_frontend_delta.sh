#!/usr/bin/env bash
# Apply the map-2 frontend delta over the verified map-1 release.
set -euo pipefail
[[ ${EUID} -eq 0 ]] || { echo 'Run as root.' >&2; exit 1; }
archive=${1:?Usage: update_frontend_delta.sh ARCHIVE EXPECTED_SHA256}
expected=${2:?Expected SHA256 is required}
[[ $expected =~ ^[a-f0-9]{64}$ ]] || exit 1
printf '%s  %s\n' "$expected" "$archive" | sha256sum -c -
root=/opt/trek-osaka
base="$root/releases/map-1"
release="$root/releases/map-2"
test "$(cat "$base/VERSION")" = '5.0.1+osaka.map.1'
test "$(docker exec trek-osaka-gcp-app-1 cat /app/server/VERSION)" = '5.0.1+osaka.map.1'
[[ ! -e "$release" ]] || { echo 'Release exists; inspect before retrying.' >&2; exit 1; }
install -d -m 700 "$release"
# Shared files remain immutable; changed files are unlinked before extraction.
cp -al "$base/public" "$release/public"
tar --no-same-owner --unlink-first -xzf "$archive" -C "$release"
test "$(cat "$release/VERSION")" = '5.0.1+osaka.map.2'
chmod 644 "$release/VERSION"
python3 - "$release" <<'PY'
import hashlib,json,sys
from pathlib import Path
root=Path(sys.argv[1])
manifest=json.loads((root/'delta-manifest.json').read_text())
for item in manifest:
    p=(root/item['path']).resolve()
    assert p.is_relative_to(root.resolve())
    assert hashlib.sha256(p.read_bytes()).hexdigest()==item['sha256'],item['path']
print('DELTA_FILES_VERIFIED',len(manifest))
PY
cp -p "$root/compose.frontend.yaml" "$release/compose.frontend.previous.yaml"
sed "s|/releases/map-1/|/releases/map-2/|g" "$root/compose.frontend.yaml" > "$release/compose.frontend.next.yaml"
compose=(docker compose -f "$root/compose.yaml" -f "$root/compose.edge.yaml")
"${compose[@]}" -f "$release/compose.frontend.next.yaml" config --quiet
activated=false
rollback() {
  if $activated; then
    cp -p "$release/compose.frontend.previous.yaml" "$root/compose.frontend.yaml"
    "${compose[@]}" -f "$root/compose.frontend.yaml" up -d --no-deps app
    echo 'Delta check failed; map-1 frontend restored.' >&2
  fi
}
trap rollback ERR
cp -p "$release/compose.frontend.next.yaml" "$root/compose.frontend.yaml"
activated=true
"${compose[@]}" -f "$root/compose.frontend.yaml" up -d --no-deps app
ready=false
for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1:4180/api/health >/dev/null; then ready=true; break; fi
  sleep 3
done
if ! $ready; then false; fi
docker exec trek-osaka-gcp-app-1 cat /app/server/VERSION
sqlite3 "$root/state/data/travel.db" 'PRAGMA quick_check; SELECT COUNT(*) FROM places; SELECT COUNT(*) FROM places WHERE lat IS NOT NULL AND lng IS NOT NULL;'
trap - ERR
echo FRONTEND_DELTA_OK
