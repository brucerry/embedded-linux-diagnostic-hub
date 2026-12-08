#!/bin/bash
set -euo pipefail
umask 022
d="$(cd -- "$(dirname -- "$0")" && pwd -P)"
cd /product
mkdir -p /out/electron /out/7zip /out/.cache /out/tmp
export HOME=/out ELECTRON_BUILDER_CACHE=/out/.cache TMPDIR=/out/tmp
python3 "$d/check-toolchain.py" "$(command -v node)"
test "$(node -v)" = v24.22.3
curl --proto '=https' --proto-redir '=https' -fsSL --max-time 120 -o /out/electron/electron-v44.5.1-linux-x64.zip https://github.com/electron/electron/releases/download/v44.5.1/electron-v44.5.1-linux-x64.zip
echo '5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5  /out/electron/electron-v44.5.1-linux-x64.zip' | sha256sum -c -
curl --proto '=https' --proto-redir '=https' -fsSL --max-time 120 -o /out/7zip/tool.tar.gz https://github.com/electron-userland/electron-builder-binaries/releases/download/7zip%401.0.0/7zip-linux-x64.tar.gz
echo 'd151bb44b2a9d9bfc52813ce4cac042916394a0ab8a56bd5d221a5dc9ef8d5d7  /out/7zip/tool.tar.gz' | sha256sum -c -
tar --no-same-owner -xzf /out/7zip/tool.tar.gz -C /out/7zip
z="$(find /out/7zip -type f -name 7zz -print -quit)"
test -n "$z" && test -x "$z"
echo "9a556170350dafb60a97348b86a94b087d97fd36007760691576cac0d88b132b  $z" | sha256sum -c -
export ELECTRON_BUILDER_7ZIP_PATH="$z"
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund --fetch-retries=0
test "$(node -p 'require("./node_modules/electron-builder/package.json").version')" = 26.15.3
npm run build
npm run build:linux-native
echo '33e73073dc3798e23cda7bb08fa8d0501db7c489aab31bffa05db2a6b5039034  dist-linux-native/diagnostic_hub_rename_noreplace.node' | sha256sum -c -
./node_modules/.bin/electron-builder --linux --x64 --dir --publish never --config.electronDist=/out/electron --config.directories.output=/out/packed
node scripts/verify-shipping-ssh2.cjs /out/packed/linux-unpacked/resources/app.asar
python3 "$d/normalize.py" /out/packed/linux-unpacked --apply-mtimes
node - <<'NODE'
require('tar').create({file:'/out/1.tar',portable:true,cwd:'/out/packed/linux-unpacked',prefix:'Diagnostic-Hub-linux-x64'},['.']).catch(e=>{console.error(e);process.exitCode=1});
NODE
echo 'd9e7eac3ce61355d03e81c234dd2396ec450b9c7f61ca85ed7263c528c777276  /out/1.tar' | sha256sum -c -
touch -d '@1796692688' /out/1.tar
"$z" a -tgzip -mx=9 -bd /out/Diagnostic-Hub-linux-x64.tar.gz /out/1.tar
python3 "$d/accept_archive.py" /out/Diagnostic-Hub-linux-x64.tar.gz
