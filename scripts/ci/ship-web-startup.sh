#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_RUN_ATTEMPT" = 1
test "$GITHUB_REPOSITORY" = brucerry/embedded-linux-diagnostic-hub
test "$GITHUB_SHA" = "$(git rev-parse HEAD)"
uid=$(id -u)
gid=$(id -g)
test "$uid" != 0
node=$(realpath -- "$(command -v node)")
selection=validation/stock-web/web-startup-selection.json
browsers=$(realpath -- "$HOME/.cache/ms-playwright")
for engine in chromium firefox webkit; do
    home=$(mktemp -d "$RUNNER_TEMP/stock-web-$engine.XXXXXXXX")
    /usr/bin/sudo -n /usr/bin/unshare --net --mount --propagation private --pid --fork --mount-proc \
        /bin/bash -ec '
        /usr/sbin/ip link set lo up
        exec /usr/bin/setpriv --reuid="$1" --regid="$2" --init-groups --inh-caps=-all --ambient-caps=-all \
            --bounding-set=-all --no-new-privs /usr/bin/env -i \
            PATH=/usr/sbin:/usr/bin:/bin LANG=C.UTF-8 HOME="$3" PLAYWRIGHT_BROWSERS_PATH="$4" \
            RUNNER_ENVIRONMENT=github-hosted GITHUB_REPOSITORY=brucerry/embedded-linux-diagnostic-hub \
            GITHUB_SHA="$8" GITHUB_JOB="$9" GITHUB_WORKSPACE="${10}" GITHUB_RUN_ID="${11}" GITHUB_RUN_ATTEMPT=1 \
            /usr/bin/python3 -I -B scripts/ci/observe-web-linux-pid1-reaper.py "$5" "$6" "$7"
    ' _ "$uid" "$gid" "$home" "$browsers" "$node" "$engine" "$selection" "$GITHUB_SHA" "$GITHUB_JOB" "$GITHUB_WORKSPACE" "$GITHUB_RUN_ID"
done
