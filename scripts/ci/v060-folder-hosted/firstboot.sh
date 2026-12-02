#!/bin/bash
set -euo pipefail
umask 077
work=/home/hub-install-ci
test "$HOME" = "$work"
test "$(id -u)" = 21394
case "${1:-firstboot}" in
    firstboot) mode=firstboot; prefix=display ;;
    busy) mode=busy; prefix=busy-display ;;
    *) exit 64 ;;
esac
stage() { printf '%s\n' "$1" > "$work/result/$mode-stage.txt"; }
stage display-check-slot
test ! -e /tmp/.X11-unix/X181
test ! -e /tmp/.X181-lock
export DISPLAY=:181 XAUTHORITY="$work/$prefix.auth"
stage display-create-auth
: > "$XAUTHORITY"
: > "$work/$prefix.empty"
: > "$work/$prefix.ready"
cookie=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
test "${#cookie}" = 32
printf 'add %s MIT-MAGIC-COOKIE-1 %s\n' "$DISPLAY" "$cookie" | xauth -q -f "$XAUTHORITY"
unset cookie
test -s "$XAUTHORITY"
stage display-await-server
Xvfb "$DISPLAY" -displayfd 3 -auth "$XAUTHORITY" -screen 0 1280x800x24 -nolisten tcp -noreset 3>"$work/$prefix.ready" >"$work/result/$mode-xvfb.out" 2>&1 &
xvfb=$!
trap 'kill "$xvfb" 2>/dev/null || true; wait "$xvfb" 2>/dev/null || true' EXIT
for _ in $(seq 1 100); do
    if test -s "$work/$prefix.ready"; then break; fi
    if ! kill -0 "$xvfb"; then stage display-server-exited; exit 1; fi
    sleep .1
done
test "$(cat "$work/$prefix.ready")" = 181
stage display-authorize-client
/usr/bin/python3 -IB "$work/window-close.py" --probe-private-display >/dev/null 2>&1
stage display-reject-unauthed-client
if XAUTHORITY="$work/$prefix.empty" /usr/bin/python3 -IB "$work/window-close.py" --probe-private-display >/dev/null 2>&1; then
    exit 1
fi
printf '%s\n' private-display-ready > "$work/result/$mode-stage.txt"
timeout 150 /usr/bin/python3 -IB "$work/$mode.py"
