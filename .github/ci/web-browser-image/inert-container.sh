#!/usr/bin/env bash
set -euo pipefail
scope=(
    --rm --pull never --platform linux/amd64 --user 1000:1000
    --read-only --network none --cap-drop ALL --security-opt no-new-privileges=true
    --ipc private --shm-size 128m --pids-limit 64
    --tmpfs /tmp:rw,nosuid,nodev,mode=1777,size=128m
    --mount "type=bind,src=$GITHUB_WORKSPACE/.github/ci/web-browser-image,dst=/fixture,readonly"
)
case "${1:-}" in
    --namespace-only)
        docker run "${scope[@]}" --entrypoint /bin/bash "$IMAGE" -euc '
            /usr/bin/node /fixture/preflight.mjs
            /usr/bin/unshare --user --map-root-user /usr/bin/true
        '
        ;;
    --render)
        docker run "${scope[@]}" --entrypoint /bin/bash "$IMAGE" -euc '
            /usr/bin/node /fixture/preflight.mjs
            /usr/bin/unshare --user --map-root-user /usr/bin/true
            /usr/bin/stat -fc "shm_blocks=%b shm_block_bytes=%S" /dev/shm
            snapshot() {
                if test -r /sys/fs/cgroup/pids.events; then
                    awk "\$1 == \"max\" && NF == 2 { print \$2 }" /sys/fs/cgroup/pids.events
                fi
            }
            before="$(snapshot)"
            mkdir -m 700 /tmp/home /tmp/profile
            export HOME=/tmp/home XDG_CACHE_HOME=/tmp/home XDG_CONFIG_HOME=/tmp/home
            set +e
            /usr/bin/timeout --kill-after=3s 18s \
                /ms-playwright/chromium-1243/chrome-linux64/chrome \
                --headless --user-data-dir=/tmp/profile --disable-background-networking \
                --no-first-run --no-default-browser-check --dump-dom file:///fixture/inert.html \
                >/tmp/result 2>/tmp/browser.stderr
            code=$?
            set -e
            after="$(snapshot)"
            printf "pids.events max before=%s after=%s\n" "${before:-unavailable}" "${after:-unavailable}"
            printf "Chromium exit=%s\n" "$code"
            test "$code" = 0
            grep -Fq "<p id=\"probe\">hub-inert-render-v1</p>" /tmp/result
            printf "pinned_chromium_inert_render_only_complete\n"
        '
        ;;
    *) exit 64 ;;
esac
