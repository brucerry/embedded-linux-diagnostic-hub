#!/usr/bin/env bash
# For the hosted Xvfb display only. Never start or replace a manager on a user's desktop.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ ${DISPLAY:-} =~ ^:[0-9]+(\.[0-9]+)?$ && -n ${XAUTHORITY:-} && -r $XAUTHORITY && $# -gt 0 ]]
command -v openbox >/dev/null
command -v xprop >/dev/null
manager_id() {
    xprop -root _NET_SUPPORTING_WM_CHECK |
        sed -nE 's/^_NET_SUPPORTING_WM_CHECK\(WINDOW\): window id # (0x[0-9a-f]+)$/\1/p'
}
[[ -z $(manager_id) ]]
openbox --sm-disable &
manager=$!
cleanup(){
    kill "$manager" 2>/dev/null || :
    wait "$manager" 2>/dev/null || :
}
trap cleanup EXIT
ready=false
for _ in {1..50}; do
    kill -0 "$manager"
    id=$(manager_id)
    if [[ $id =~ ^0x[1-9a-f][0-9a-f]*$ ]] &&
       xprop -id "$id" _NET_WM_NAME | grep -Eq '^_NET_WM_NAME\(UTF8_STRING\) = "Openbox"$'; then
        ready=true
        break
    fi
    sleep .1
done
if [[ $ready != true ]]; then
    echo 'Isolated display did not acquire the Openbox window manager.' >&2
    exit 1
fi
printf 'Private Xvfb display has a verified Openbox window manager.\n'
"$@"
