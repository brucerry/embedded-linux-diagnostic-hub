#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(pwd -P)
app=$(realpath "${1:?AppImage required}")
size="${2:?MiB required}"
[[ "$size" == 1 || "$size" == 33 ]]
test -x "$app"
data=$(mktemp -d "$HOME/.hub-ssd-capture.XXXXXXXX")
sha256sum "$app"
findmnt -n -o SOURCE,FSTYPE --target "$data"
fs=$(findmnt -n -o FSTYPE --target "$data")
[[ "$fs" == ext4 || "$fs" == xfs ]]
test "$(df -PB1 "$data" | awk 'NR==2 {print $4}')" -ge 1073741824
mkdir "$data"/{runtime,cache,localtmp}
log="$data/driver.log"
timeout --kill-after=10s 155s bwrap --die-with-parent --unshare-net --bind / / --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
  /bin/bash -c 'set -e; mkdir -m 1777 /tmp/.X11-unix; exec "$@"' _ \
  env -i PATH="$PATH" HOME="$data" USER="$(id -un)" LOGNAME="$(id -un)" LANG=C.UTF-8 XDG_SESSION_TYPE=x11 \
  TMPDIR="$data/localtmp" XDG_RUNTIME_DIR="$data/runtime" XDG_CACHE_HOME="$data/cache" DBUS_SESSION_BUS_ADDRESS="unix:path=$data/runtime/absent-bus" \
  HUB_TEST_EXECUTABLE="$app" HUB_TEST_WORK="$data" HUB_STORAGE_PROGRESS="$data/progress.json" HUB_STORAGE_RECEIPT="$data/result.json" \
  HUB_STORAGE_PHASES="$data/phases.ndjson" HUB_STORAGE_SIZE="$size" \
  xvfb-run -a -s '-screen 0 1440x900x24 -nolisten tcp' \
  python3 -IB "$root/tests/fixtures/observe-hosted-capture-exit.py" 6 "$data/shutdown.json" -- \
  "$root/node_modules/.bin/tsx" "$root/tests/fixtures/hosted-appimage-capture.ts" \
  > "$log" 2>&1 || { rc=$?; [[ ! -f "$data/phases.ndjson" ]] || cat "$data/phases.ndjson"; tail -40 "$log"; exit "$rc"; }
jq -e --argjson size "$size" '(.workloads|length)==1 and .workloads[0].bytes==($size*1048576) and .workloads[0].frames==($size*64) and .qualification==false' "$data/result.json"
jq -se 'map(.phase)==["append_begin","append_end","seal_begin","seal_end","replay_begin","replay_end"] and (map(.elapsedMs) == (map(.elapsedMs)|sort))' "$data/phases.ndjson"
jq -e '.driverExit==0 and .noOwnedChildren==true and .releaseAcceptance==false' "$data/shutdown.json"
cat "$data/result.json" "$data/phases.ndjson" "$data/shutdown.json"
