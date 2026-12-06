#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$GITHUB_ACTIONS:$RUNNER_ENVIRONMENT:$RUNNER_OS" = true:github-hosted:Linux
[[ "$DISPLAY" =~ ^:[0-9]+(\.0)?$ ]]
test -f "$XAUTHORITY"
work=$HUB_MEMORY_SAVE_CYCLE_WORK
[[ "$work" = "$RUNNER_TEMP"/hub-native-save-cycle.*/private ]]
test "$(realpath "$work")" = "$work"
test -d "$work" && test ! -L "$work"
test "$(stat -c '%u:%a' "$work")" = "$(id -u):700"
# Reject an ambient WM; only a child started under this private display may manage it.
if xprop -root -notype _NET_SUPPORTING_WM_CHECK | grep -Eq '0x[1-9a-fA-F][0-9a-fA-F]*'; then
    echo 'Unexpected existing window manager on the test display' >&2
    exit 1
fi
mkdir -m 700 "$work/wm-config"
XDG_CONFIG_HOME="$work/wm-config" openbox --sm-disable >"$work/wm.log" 2>&1 &
wm=$!
trap 'kill "$wm" 2>/dev/null || true; wait "$wm" 2>/dev/null || true' EXIT
ready=false
for _ in $(seq 1 80); do
    kill -0 "$wm"
    id="$(xprop -root -notype _NET_SUPPORTING_WM_CHECK | grep -Eo '0x[1-9a-fA-F][0-9a-fA-F]*' || true)"
    if [[ "$id" =~ ^0x[1-9a-fA-F][0-9a-fA-F]*$ ]] &&
       xprop -id "$id" -notype _NET_WM_NAME | grep -Fxq '_NET_WM_NAME = "Openbox"' &&
       xprop -root -notype _NET_SUPPORTED | grep -qw _NET_WM_STATE_HIDDEN; then
        ready=true
        break
    fi
    sleep 0.1
done
test "$ready" = true
timeout --kill-after=5s 18s node_modules/electron/dist/electron tests/fixtures/memory-product-x11-control.cjs
kill -0 "$wm"
node tests/fixtures/memory-product-native-save-cycle-bootstrap.mjs
