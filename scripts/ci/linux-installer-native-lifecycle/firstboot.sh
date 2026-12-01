#!/bin/bash
set -euo pipefail
umask 077
work=/home/hub-install-ci
test "$HOME" = "$work"
test "$(id -u)" = 21394
test ! -e /tmp/.X11-unix/X181
test ! -e /tmp/.X181-lock
export DISPLAY=:181 XAUTHORITY="$work/display.auth"
: > "$XAUTHORITY"
: > "$work/display.empty"
cookie=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
test "${#cookie}" = 32
# Read the cookie on stdin so it is never put in step output or a process command line.
printf 'add %s MIT-MAGIC-COOKIE-1 %s\n' "$DISPLAY" "$cookie" | xauth -q -f "$XAUTHORITY"
unset cookie
Xvfb "$DISPLAY" -auth "$XAUTHORITY" -screen 0 1280x800x24 -nolisten tcp -noreset >"$work/result/xvfb.out" 2>&1 &
xvfb=$!
trap 'kill "$xvfb" 2>/dev/null || true; wait "$xvfb" 2>/dev/null || true' EXIT
ready=0
for _ in $(seq 1 30); do
    if xdpyinfo > /dev/null 2>&1; then ready=1; break; fi
    kill -0 "$xvfb"; sleep .1
done
test "$ready" = 1
! XAUTHORITY="$work/display.empty" /usr/bin/python3 -IB "$work/window-close.py" --probe-private-display >/dev/null 2>&1
printf '%s\n' private-display-ready > "$work/result/firstboot-stage.txt"
timeout 150 /usr/bin/python3 -IB "$work/firstboot.py"
