#!/usr/bin/env bash
# Run by the VM owner with a reviewed commit. Never accepts a CI upload.
set -euo pipefail
[[ $EUID == 0 && $1 =~ ^[a-f0-9]{40}$ ]]
base=/opt/trek-osaka/delivery
lock=303a329b938871c887e1783cb20dcee2665f55e68343e472f907fc6f33774a11
install -d -m 755 "$base/deps"
dest="$base/deps/$lock"
if [[ -d $dest ]]; then echo 'Runtime already prepared'; exit 0; fi
tmp=$(mktemp -d "$base/deps/.install.XXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
mkdir server shared
for file in package-lock.json package.json server/package.json shared/package.json; do
    curl -fsSL --retry 3 "https://raw.githubusercontent.com/evavesun/trek/$1/$file" -o "$file"
done
sha256sum -c - <<EOF
$lock  package-lock.json
1bb3b753d8c50afd778c56d05f2468ac4a3236b789d76d1c5041586b9be41c9b  package.json
15617f14bf6a4e1f657c1371e6bddffb34f527b096433e2b8fbd90981b479422  server/package.json
4cf8801049aa832f225da512281564f5e766565e87b26334a6180c48841a55ee  shared/package.json
EOF
chown 1000:1000 . server shared
docker run --rm --user 1000:1000 --memory=360m --memory-swap=768m --cpus=0.45 \
  --security-opt no-new-privileges --cap-drop ALL -e HOME=/tmp -e NODE_OPTIONS=--max-old-space-size=280 \
  -v "$tmp:/app" -w /app node:24-trixie-slim \
  npm ci --workspace=server --omit=dev --ignore-scripts --no-audit --no-fund
mkdir -p server/node_modules shared/node_modules
test -d node_modules
chown -hR root:root .
chmod 755 .
docker run --rm --user 1000:1000 --network none --read-only --cap-drop ALL \
  --memory=140m --cpus=0.45 -v "$tmp:/app:ro" -w /app/server --entrypoint node "$(cat "$base/image")" \
  -e 'require("tsconfig-paths/register"); new (require("better-sqlite3"))(":memory:").close(); console.log(require("semver/package.json").version, require("ws/package.json").version)'
mv -T "$tmp" "$dest"
trap - EXIT
echo 'Runtime ready'
