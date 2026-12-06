#!/usr/bin/env bash
set -euo pipefail
cd "$HUB_CAPTURE_SOURCE"
test "$(git rev-parse 'HEAD^{tree}')" = "$HUB_LANE_TREE"
test "$(node -v)" = v24.22.2
umask 077
scratch="$(mktemp -d "$RUNNER_TEMP/hub-linux-replay.XXXXXXXX")"
export npm_config_cache="$scratch/npm" electron_config_cache="$scratch/electron"
export ELECTRON_BUILDER_CACHE="$scratch/builder" TMPDIR="$scratch/tmp"
export ELECTRON_BUILDER_7ZIP_PATH=/usr/bin/7z
mkdir "$TMPDIR"
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund --fetch-retries=0
node - <<'NODE'
const a=require('node:assert/strict'), f=require('node:fs'), c=require('node:crypto');
const pkg=require('./package.json');
a.equal(pkg.scripts['package:linux'], 'umask 022 && npm run build && npm run build:linux-native && electron-builder --linux AppImage tar.gz --x64 --publish never');
a.equal(require('./node_modules/electron/package.json').version,'44.5.1');
a.equal(require('./node_modules/electron/checksums.json')['electron-v44.5.1-linux-x64.zip'],'5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5');
a.equal(c.createHash('sha256').update(f.readFileSync('node_modules/electron/install.js')).digest('hex'),'3b9e0c3c9070edbdb732dc05ed23c6f1c6b7a404bd623033a2f0b71052534e93');
a.equal(require('./node_modules/electron-builder/package.json').version, '26.15.3');
for(const key of Object.keys(process.env)) {
  a.ok(!/^(?:electron|npmconfigelectron|npmpackageconfigelectron)(?:nightlymirror|mirror|customdir|customfilename|customversion|useremotechecksums|overridedistpath)$/i.test(key.replaceAll('_','')));
}
NODE
ELECTRON_INSTALL_PLATFORM=linux ELECTRON_INSTALL_ARCH=x64 node node_modules/electron/install.js
node scripts/verify-shipping-ssh2.cjs
npm run typecheck
node --import tsx --test tests/capture-storage.test.ts
node --import tsx --test tests/native-capture-encode-journal.test.ts
if [[ "$HUB_LANE" == new ]]; then node --import tsx --test tests/native-capture-decode-journal.test.ts; fi
umask 022
npm run build
npm run build:linux-native
./node_modules/.bin/electron-builder --linux AppImage tar.gz --x64 --publish never --config.electronDist="$PWD/node_modules/electron/dist"
node scripts/verify-shipping-ssh2.cjs release/linux-unpacked/resources/app.asar
