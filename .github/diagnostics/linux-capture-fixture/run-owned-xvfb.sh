#!/usr/bin/env bash
set -euo pipefail
umask 077
(($#>=2)) || exit 64
private=$1; shift
[[ -d $private && ! -L $private && -O $private ]]
for t in Xvfb xauth mcookie node timeout; do
 command -v "$t" >/dev/null || { printf 'HUB_DIRECT_XVFB_MISSING %s\n' "$t" >&2; exit 65; }
done
d=181
while [[ -e /tmp/.X$d-lock || -e /tmp/.X11-unix/X$d ]]; do
 d=$((d+1)); ((d<200)) || { printf 'HUB_DIRECT_XVFB_NO_DISPLAY\n' >&2; exit 66; }
done
export DISPLAY=:$d
export XAUTHORITY="$private/xauthority"
( set -o noclobber; : > "$XAUTHORITY" )
token=$(mcookie)
probe="$(dirname "$0")/x11-ready.mjs"
[[ "$token" =~ ^[a-f0-9]{32}$ ]]
printf 'add %s MIT-MAGIC-COOKIE-1 %s\n' "$DISPLAY" "$token" | xauth -q -f "$XAUTHORITY" >"$private/xauth.log" 2>&1 || { printf 'HUB_DIRECT_XVFB_AUTH_FAILED\n' >&2; exit 67; }
Xvfb "$DISPLAY" -auth "$XAUTHORITY" -screen 0 1280x800x24 -nolisten tcp >"$private/xvfb.log" 2>&1 &
server=$!
clean() {
 if kill -0 "$server" 2>/dev/null; then kill -TERM "$server" 2>/dev/null || :; fi
 wait "$server" 2>/dev/null || :
}
trap clean EXIT
for ((i=0;i<40;i++)); do
 if ! kill -0 "$server" 2>/dev/null; then printf 'HUB_DIRECT_XVFB_SERVER_FAILED\n' >&2; exit 68; fi
 if printf '%s\n' "$token" | timeout 1s node "$probe" "$DISPLAY"; then
   unset token
   printf 'HUB_DIRECT_XVFB_READY\n' >&2
   "$@"
   exit 0
 fi
 sleep .1
done
printf 'HUB_DIRECT_XVFB_READINESS_TIMEOUT\n' >&2
exit 69
