#!/usr/bin/env bash
set -euo pipefail
stage=runner-identity
admission_exit() {
    rc=$?
    trap - EXIT
    if (( rc != 0 )); then printf 'Hosted Linux preflight refused: stage=%s exit=%s\n' "$stage" "$rc" >&2; fi
    exit "$rc"
}
trap admission_exit EXIT
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
test "${RUNNER_ARCH:-}" = X64
test "$#" -eq 1
stage=physical-scratch
root=$(realpath -e "$1")
runner_temp=$(realpath -e "$RUNNER_TEMP")
test "$root" = "$1" && test -d "$root"
case "$root" in "$runner_temp"/hub-native-storage.*) ;; *) exit 1 ;; esac
test "$(id -u)" != 0
test "$(stat -c '%u' "$root")" = "$(id -u)"
test "$(stat -c '%a' "$root")" = 700
stage=fuse-access
test -c /dev/fuse && test -r /dev/fuse && test -w /dev/fuse
stage=native-tool-inventory
missing=0
for tool in ip sudo Xvfb xauth xprop dbus-run-session fusermount3; do
    if ! command -v "$tool" >/dev/null; then
        printf 'Missing hosted prerequisite: %s\n' "$tool" >&2
        missing=1
    fi
done
test "$missing" = 0
stage=disk-filesystem
findmnt -n -o FSTYPE --target "$root" | grep -Eq '^(ext4|xfs|btrfs)$'
owner=$(id -un)
ns="hub-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
[[ $ns =~ ^hub-[0-9]{1,20}-[0-9]{1,4}$ ]]
test -z "$(sudo -n ip netns list | awk -v n="$ns" '$1==n')"
stage=namespace-create
sudo -n ip netns add "$ns"
retire() {
    rc=$?
    trap - EXIT
    if (( rc != 0 )); then printf 'Hosted Linux preflight refused: stage=%s exit=%s\n' "$stage" "$rc" >&2; fi
    if test -n "$(sudo -n ip netns pids "$ns")"; then
        printf '%s\n' 'Owned network namespace still has a process.' >&2
        exit 1
    fi
    sudo -n ip netns delete "$ns" || exit 1
    test -z "$(sudo -n ip netns list | awk -v n="$ns" '$1==n')" || exit 1
    exit "$rc"
}
trap retire EXIT
stage=namespace-loopback
sudo -n ip -n "$ns" link set lo up
stage=unprivileged-admission
sudo -n ip netns exec "$ns" sudo -n -u "$owner" env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C EXPECTED_UID="$(id -u)" CHECK_TMP="$root" bash -ec '
    test "$(id -u)" = "$EXPECTED_UID" && test "$(id -u)" != 0
    test "$(ip -o link show | wc -l)" = 1
    ip -o -4 addr show dev lo | grep -F "127.0.0.1/8" >/dev/null
    test -z "$(ip route show default)"
    test -z "$(ip -6 route show default)"
    test -r /dev/fuse && test -w /dev/fuse
    test -w "$CHECK_TMP"
'
printf '%s\n' 'hosted isolated Linux preflight passed; stock AppImage not launched'
