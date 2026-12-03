#!/usr/bin/env bash
set -euo pipefail
output="${1:?absolute output directory required}"
[[ "$output" = /* && ! -e "$output" ]]
test "$(node -v)" = v24.22.2
node scripts/verify-shipping-ssh2.cjs
umask 022
npm run build
npm run build:linux-native
./node_modules/.bin/electron-builder --linux AppImage --x64 --publish never --config.directories.output="$output"
test -x "$output/Diagnostic-Hub-linux-x64.AppImage"
