#!/usr/bin/env bash
set -euo pipefail
output="${1:?absolute output directory required}"
[[ "$output" = /* && ! -e "$output" ]]
test "$(node -v)" = v24.22.2
printf "%s\n" "::group::Verify shipping SSH dependency"
node scripts/verify-shipping-ssh2.cjs
printf "%s\n" "::endgroup::" "::group::Bundle application"
umask 022
npm run build
printf "%s\n" "::endgroup::" "::group::Compile Linux native helper"
npm run build:linux-native
printf "%s\n" "::endgroup::" "::group::Package AppImage"
./node_modules/.bin/electron-builder --linux AppImage --x64 --publish never --config.directories.output="$output"
test -x "$output/Diagnostic-Hub-linux-x64.AppImage"
printf "%s\n" "::endgroup::"
