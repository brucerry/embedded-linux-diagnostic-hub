#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_ACTIONS" = true && test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_REPOSITORY" = brucerry/embedded-linux-diagnostic-hub
case "$GITHUB_REF:${1:-chromium}" in
    refs/heads/review/v060-web-same-job-chromium:chromium|refs/heads/review/v060-web-one-zip-dual-browser:chromium)
        browser="$RUNNER_TEMP/hub-cft-staged/chrome-headless-shell-linux64"; driver=driver.mjs ;;
    refs/heads/review/v060-web-same-job-firefox:firefox|refs/heads/review/v060-web-one-zip-dual-browser:firefox|refs/heads/review/v060-web-cross-os-browsers:firefox|refs/heads/review/v060-web-cross-os-browser-diagnostic:firefox)
        browser="$RUNNER_TEMP/hub-firefox-staged"; driver=firefox-driver.mjs ;;
    *) exit 1 ;;
esac
test "$GITHUB_JOB" = hosted-web
root=$(realpath "$GITHUB_WORKSPACE")
test "$(git -C "$root" rev-parse HEAD)" = "$GITHUB_SHA"
D="$root/.github/ci/web-same-job"
node=$(realpath "$(command -v node)")
uid=$(id -u); gid=$(id -g); test "$uid" -ne 0
bwrap="$RUNNER_TEMP/hub-v060-bwrap/bwrap"
test -x "$bwrap" && test ! -u "$bwrap" && test ! -g "$bwrap"
printf '%s  %s\n' bf6cf3d4456665f5d80c14eb79a76e0ce87b39a0883e614a161658b4ec33492c "$bwrap" | sha256sum -c -
names=$(mktemp -d "$RUNNER_TEMP/hub-web-browser-names.XXXXXXXX")
printf 'probe:x:%s:%s:Probe:/scratch/home:/bin/false\n' "$uid" "$gid" > "$names/passwd"
printf 'probe:x:%s:\n' "$gid" > "$names/group"
printf '127.0.0.1 localhost\n' > "$names/hosts"
printf 'hosts: files\n' > "$names/nsswitch.conf"
scratch=$(mktemp -d "$RUNNER_TEMP/hub-web-browser-scratch.XXXXXXXX")
mkdir -m 700 "$scratch/home"
exec timeout --kill-after=3s 40s "$bwrap" --unshare-user --uid "$uid" --gid "$gid" --unshare-net --unshare-pid --unshare-ipc \
    --die-with-parent --new-session --as-pid-1 --clearenv \
    --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
    --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
    --ro-bind "$names/passwd" /etc/passwd --ro-bind "$names/group" /etc/group \
    --ro-bind "$names/hosts" /etc/hosts --ro-bind "$names/nsswitch.conf" /etc/nsswitch.conf \
    --ro-bind "$node" /runtime/node --ro-bind "$D" /diagnostic \
    --ro-bind "$browser" /browser \
    --ro-bind "$RUNNER_TEMP/hub-pw-core" /sdk --ro-bind "$RUNNER_TEMP/hub-web-selected" /case \
    --bind "$scratch" /scratch --setenv PATH /usr/bin --setenv HOME /scratch/home \
    --setenv XDG_CACHE_HOME /scratch/home --setenv XDG_CONFIG_HOME /scratch/home \
    /usr/bin/python3 -IB /diagnostic/supervise.py -- /runtime/node "/diagnostic/$driver"
