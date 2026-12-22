#!/bin/bash
# Run once on the existing VM with a bcrypt verifier as the only stdin line.
set -euo pipefail
test "$(id -u)" = 0
cd "$(dirname "$0")"
read -r verifier
[[ $verifier =~ ^\$2[aby]\$[0-9]{2}\$[./a-zA-Z0-9]{53}$ ]]
python3 -c 'import jwt,cryptography'
root=/opt/trek-osaka
base="$root/delivery"
app=trek-osaka-gcp-app-1
proxy=trek-osaka-gcp-proxy-1
dest=/usr/local/lib/trek-delivery
test -f "$root/compose.frontend.yaml"
docker exec "$app" test -f /app/shared/dist/index.cjs
docker exec "$app" test -f /app/server/VERSION
image=$(docker inspect "$app" --format '{{.Config.Image}}')
[[ $image =~ ^mauriceboe/trek@sha256:[0-9a-f]{64}$ ]]
docker image inspect "$image" > /dev/null
test "$(docker inspect "$proxy" --format '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}')" = '172.18.0.1' || test -f "$base/Caddyfile.original"
install -d -m 700 "$base" "$base/releases"
install -d -m 755 "$dest"
install -m 644 receiver.py "$dest/receiver.py"
if ! test -f "$base/Caddyfile.original"; then
  echo "0e4913c6e6bdeb24a846e1f5f4eda56009fae7c2f810520345b06a0acffb31b9  $root/Caddyfile" | sha256sum -c -
  cp -p "$root/Caddyfile" "$base/Caddyfile.original"
  printf '%s\n' "$image" > "$base/image"
fi
test "$(cat "$base/image")" = "$image"
if ! id trek-gateway >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin trek-gateway
fi
echo 'trek-gateway ALL=(root) NOPASSWD: /usr/bin/python3 -I /usr/local/lib/trek-delivery/receiver.py apply' > "$base/sudoers"
visudo -cf "$base/sudoers"
install -m 440 "$base/sudoers" /etc/sudoers.d/trek-delivery
if ! docker network inspect trek-preview-net >/dev/null 2>&1; then
  docker network create --internal --driver bridge --opt com.docker.network.bridge.gateway_mode_ipv4=isolated trek-preview-net
fi
test "$(docker network inspect trek-preview-net --format '{{.Internal}}')" = true
if ! docker network inspect trek-preview-net --format '{{range .Containers}}{{println .Name}}{{end}}' | grep -qx "$proxy"; then
  docker network connect trek-preview-net "$proxy"
fi
cat >/etc/systemd/system/trek-delivery.service <<'UNIT'
[Unit]
Description=TREK OIDC delivery receiver
After=docker.service network-online.target
Requires=docker.service
[Service]
User=trek-gateway
ExecStart=/usr/bin/python3 -I /usr/local/lib/trek-delivery/receiver.py serve
Restart=always
RestartSec=8
PrivateTmp=true
MemoryMax=180M
TasksMax=48
UMask=0077
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable trek-delivery.service
systemctl restart trek-delivery.service
sleep 2
systemctl is-active trek-delivery.service
test "$(curl -sS -o /dev/null -w '%{http_code}' -d '' http://172.18.0.1:9831/_delivery/production)" = 403
cp "$base/Caddyfile.original" "$base/Caddyfile.next"
cat >>"$base/Caddyfile.next" <<CADDY

stage.35.212.151.32.sslip.io {
    header X-Robots-Tag "noindex, nofollow"
    header Cache-Control "no-store"
    handle /_delivery/* {
        request_body {
            max_size 180MiB
        }
        reverse_proxy 172.18.0.1:9831
    }
    handle {
        basic_auth {
            preview $verifier
        }
        reverse_proxy trek-preview:3000 {
            header_up -Authorization
            header_up -Proxy-Authorization
            header_up -X-Trek-Origin-Token
            flush_interval -1
        }
    }
}
CADDY
# The live bind mount references the inode. Validate a separate file, then
# update that same inode and reload gracefully. No prod app restart.
docker cp "$base/Caddyfile.next" "$proxy:/tmp/trek-next"
docker exec "$proxy" caddy validate --config /tmp/trek-next --adapter caddyfile >"$base/validate.log" 2>&1 || { echo 'Caddy validation failed'; exit 1; }
cp "$root/Caddyfile" "$base/Caddyfile.previous"
reload() {
  docker exec "$proxy" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >"$base/reload.log" 2>&1
}
restore() {
  cat "$base/Caddyfile.previous" > "$root/Caddyfile"
  reload
}
trap restore ERR
cat "$base/Caddyfile.next" > "$root/Caddyfile"
reload
curl -fsS --retry 2 --max-time 20 https://trek-osaka.evavesun.workers.dev/api/health >/dev/null
trap - ERR
echo TREK_GATEWAY_READY
