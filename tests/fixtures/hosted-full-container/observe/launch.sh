#!/bin/bash
set -euo pipefail
umask 077
test "$#" = 4
archive=$1 project=$2 root=$3 node=$4
test "$(id -u)" != 0
test "$(stat -c %a "$root")" = 700
test -x /usr/bin/Xvfb && test -x /usr/bin/xauth && test -x /usr/bin/xdpyinfo
base="$(dirname "$0")"
echo "archive intake starting"
bash "$base/intake.sh" "$archive" "$project" "$root" > "$root/context.json"
printf '%s  %s\n' 7fde7b8afa198da66257f42ee2001d874c7355631e6d1579a5fb5ef1f246df4c "$node" | sha256sum -c --status -
test "$(git -C "$project" rev-parse HEAD)" = 1eacd58f9ac005b3ea4e6979acaca70b5dba3cda
test "$(git -C "$project" hash-object scripts/ci/linux-native-smoke.mjs)" = f365a4e20beb0f68d14cc7961f28e3af91e0e35f
echo "archive intake and runtime identity verified"
test ! -e /tmp/.X177-lock && test ! -e /tmp/.X11-unix/X177
: >"$root/Xauthority"
token=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
[[ "$token" =~ ^[a-f0-9]{32}$ ]]
echo "private display setup starting"
printf 'add :177 MIT-MAGIC-COOKIE-1 %s\n' "$token" | /usr/bin/xauth -f "$root/Xauthority" source -
unset token
/usr/bin/Xvfb :177 -screen 0 1280x800x24 -nolisten tcp -auth "$root/Xauthority" >"$root/xvfb.log" 2>&1 &
display_pid=$!
close_display(){
  if kill -0 "$display_pid" 2>/dev/null; then kill "$display_pid"; fi
  wait "$display_pid" || :
}
trap close_display EXIT
for ((i=0;i<30;i++)); do
 kill -0 "$display_pid"
 if timeout 1 env XAUTHORITY="$root/Xauthority" DISPLAY=:177 /usr/bin/xdpyinfo >/dev/null 2>&1; then break; fi
 sleep 0.2
done
timeout 2 env XAUTHORITY="$root/Xauthority" DISPLAY=:177 /usr/bin/xdpyinfo >/dev/null
if timeout 2 env XAUTHORITY=/dev/null DISPLAY=:177 /usr/bin/xdpyinfo >/dev/null 2>&1; then exit 1; fi
echo "private display verified; starting browser smoke"
(cd "$project"; timeout 100 env -i PATH=/usr/bin:/bin LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=UTC "$node" scripts/ci/linux-native-smoke.mjs "$root/context.json") | tee "$root/smoke.json"
python3 - "$root/smoke.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
assert d['status']=='pass' and d['closure'] is True and d['qualified'] is False
PY
