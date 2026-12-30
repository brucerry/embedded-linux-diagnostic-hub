#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $# == 1 && "$RUNNER_ENVIRONMENT" == github-hosted ]]
engine=$1
case "$engine" in chromium|firefox|webkit) ;; *) exit 2 ;; esac
uid=$(id -u)
gid=$(id -g)
[[ $uid != 0 ]]
node=$(realpath -- "$(command -v node)")
profile=$(mktemp -d "$RUNNER_TEMP/stock-web-${engine}.XXXXXXXX")
/usr/bin/sudo -n /usr/bin/unshare --net --mount --propagation private --pid --fork --mount-proc \
    /bin/bash -ec '
    /usr/sbin/ip link set lo up
    exec /usr/bin/setpriv --reuid="$1" --regid="$2" --init-groups --inh-caps=-all --ambient-caps=-all \
        --bounding-set=-all --no-new-privs /usr/bin/env -i \
        PATH=/usr/sbin:/usr/bin:/bin LANG=C.UTF-8 HOME="$3" PLAYWRIGHT_BROWSERS_PATH="$4" \
        /usr/bin/python3 -I -B scripts/ci/observe-stock-web-upload-pid1.py "$5" "$6"
' _ "$uid" "$gid" "$profile" "$PLAYWRIGHT_BROWSERS_PATH" "$node" "$engine"
