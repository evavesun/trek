#!/usr/bin/env bash
# Run by the VM owner with a reviewed commit. Never accepts a CI upload.
set -euo pipefail
[[ $EUID == 0 && $1 =~ ^[a-f0-9]{40}$ ]]
base=/opt/trek-osaka/delivery
lock=266e86c1255c2e33d587e94117eb4afd36bc6662d1811c2982b913b0a5d23b05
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
38e390a1f032310f47f6380816bdddd10c2157bee8f2d3cb6a2db07201afc02d  package.json
4b7be245e2870219a69ab19266642f40ea29b78ca976eee8d4f0207c56e3b1a9  server/package.json
851acea3c5ebd5aa12251db6dd9bb303df18710636be90fa64efa0cea6106ebe  shared/package.json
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
