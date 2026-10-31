#!/usr/bin/env bash
# Publish a prebuilt frontend as read-only files, preserving the runtime image.
set -euo pipefail
[[ ${EUID} -eq 0 ]] || { echo 'Run as root.' >&2; exit 1; }
archive=${1:?Usage: update_frontend.sh ARCHIVE EXPECTED_SHA256 [--resume-existing]}
expected=${2:?Expected SHA256 is required}
[[ ${expected} =~ ^[a-f0-9]{64}$ ]] || exit 1
printf '%s  %s\n' "$expected" "$archive" | sha256sum -c -
root=/opt/trek-osaka
release="$root/releases/map-1"
if [[ -e "$release" ]]; then
  [[ ${3:-} == --resume-existing ]] || { echo 'Release exists; inspect before explicitly resuming.' >&2; exit 1; }
else
  install -d -m 700 "$root/releases" "$release"
  tar --no-same-owner -xzf "$archive" -C "$release"
fi
test -f "$release/public/index.html"
test "$(cat "$release/VERSION")" = '5.0.1+osaka.map.1'
sqlite3 "$root/state/data/travel.db" 'PRAGMA quick_check;' | grep -qx ok
[[ ! -e "$release/pre-mount-update.db" ]] || { echo 'Backup already exists; inspect before retrying.' >&2; exit 1; }
sqlite3 "$root/state/data/travel.db" ".backup '$release/pre-mount-update.db'"
chmod 600 "$release/pre-mount-update.db"
# Open pages can still request their older chunks until refreshed.
docker exec trek-osaka-gcp-app-1 sh -c 'cd /app/server/public && tar -cf - assets/*.js assets/*.css workbox*.js' |
  tar --no-same-owner --skip-old-files -xf - -C "$release/public"
chmod 644 "$release/VERSION"
previous=false
if [[ -f "$root/compose.frontend.yaml" ]]; then
  cp -p "$root/compose.frontend.yaml" "$release/compose.frontend.previous.yaml"
  previous=true
fi
activated=false
compose=(docker compose -f "$root/compose.yaml" -f "$root/compose.edge.yaml")
rollback() {
  if $activated; then
    if $previous; then
      cp -p "$release/compose.frontend.previous.yaml" "$root/compose.frontend.yaml"
    else
      mv "$root/compose.frontend.yaml" "$release/compose.frontend.failed.yaml"
    fi
    local recovery=(docker compose -f "$root/compose.yaml" -f "$root/compose.edge.yaml")
    [[ ! -f "$root/compose.frontend.yaml" ]] || recovery+=(-f "$root/compose.frontend.yaml")
    "${recovery[@]}" up -d --no-deps app
    echo 'Frontend check failed; previous frontend restored.' >&2
  fi
}
trap rollback ERR
cat > "$root/compose.frontend.yaml" <<YAML
services:
  app:
    volumes:
      - $release/public:/app/server/public:ro
      - $release/VERSION:/app/server/VERSION:ro
YAML
chmod 600 "$root/compose.frontend.yaml"
activated=true
compose+=(-f "$root/compose.frontend.yaml")
"${compose[@]}" config --quiet
"${compose[@]}" up -d --no-deps app
ready=false
for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1:4180/api/health >/dev/null; then ready=true; break; fi
  sleep 3
done
if ! $ready; then false; fi
docker exec trek-osaka-gcp-app-1 cat /app/server/VERSION
sqlite3 "$root/state/data/travel.db" 'PRAGMA quick_check; SELECT COUNT(*) FROM places; SELECT COUNT(*) FROM places WHERE lat IS NOT NULL AND lng IS NOT NULL;'
trap - ERR
echo 'FRONTEND_UPDATE_OK'
