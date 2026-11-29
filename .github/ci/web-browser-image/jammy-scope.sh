#!/usr/bin/env bash
set -euo pipefail
fixture=$GITHUB_WORKSPACE/.github/ci/web-browser-image
uid="$(id -u)"; gid="$(id -g)"
test "$uid" -ne 0
bwrap=${HUB_BWRAP:-/usr/bin/bwrap}
test -x "$bwrap" && test ! -u "$bwrap" && test ! -g "$bwrap"
names=$(mktemp -d "$RUNNER_TEMP/hub-scope-names.XXXXXXXX")
printf 'probe:x:%s:%s:Probe:/tmp/home:/bin/false\n' "$uid" "$gid" > "$names/passwd"
printf 'probe:x:%s:\n' "$gid" > "$names/group"
args=(--unshare-user --uid "$uid" --gid "$gid" --unshare-net --unshare-pid --unshare-ipc
      --die-with-parent --new-session --as-pid-1 --clearenv
      --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64
      --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp
      --ro-bind "$names/passwd" /etc/passwd --ro-bind "$names/group" /etc/group
      --ro-bind "$fixture" /fixture --setenv PATH /usr/bin --setenv HOME /tmp/home
      --setenv XDG_CACHE_HOME /tmp/home --setenv XDG_CONFIG_HOME /tmp/home)
case "${1:-}" in
    --preflight) ;;
    --render) args+=(--ro-bind "$RUNNER_TEMP/hub-cft-staged/chrome-headless-shell-linux64" /browser) ;;
    *) exit 64 ;;
esac
timeout --kill-after=3s 30s "$bwrap" "${args[@]}" /usr/bin/python3 -IB /fixture/jammy-scope.py "$1"
