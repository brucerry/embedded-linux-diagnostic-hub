#!/usr/bin/env bash
set -euo pipefail
base=d883ccc7af6c95bd2510eda1b1bbe9ab91bee330
test "$(node --version)" = v24.22.2
root=$(git rev-parse --show-toplevel)
cd "$root"
! git diff --name-only "$base" -- . ':!.github/workflows/v060-serial-storage-timing.yml' ':!scripts/v060-serial-storage-timing' | grep -q .
tool=scripts/v060-serial-storage-timing
output=$(mktemp -d "${RUNNER_TEMP:-/tmp}/hub-serial-ci.XXXXXXXX")
test -d "$output" && test ! -L "$output"
env -u DISPLAY -u WAYLAND_DISPLAY -u WAYLAND_SOCKET timeout --kill-after=5 100 node --import tsx "$tool/measure.mjs" "$root" "$output" "$base"
python3 -IB "$tool/classify.py" "$output/receipt.json" >> "${GITHUB_OUTPUT:?}"
