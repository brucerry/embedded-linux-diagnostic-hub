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
test "$#" -eq 5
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

stage=bind-package-and-driver
node=$(realpath -e "$2")
deps=$(realpath -e "$3")
image=$(realpath -e "$4")
driver=$(realpath -e "$5")
for entry in "$node" "$deps" "$image" "$driver"; do
    case "$entry" in "$runner_temp"/*) ;; *) exit 1 ;; esac
done
test -x "$node" && test -x "$image" && test -f "$deps/package.json"
test "$("$node" --version)" = v24.22.2
(cd "$driver" && sha256sum -c --quiet SHA256SUMS)
digest=$(sha256sum "$image" | cut -d' ' -f1)
stage=bounded-package-capture
sudo -n ip netns exec "$ns" sudo -n -u "$owner" env -i \
    PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C HOME="$root" \
    XDG_RUNTIME_DIR="$root/run" XDG_DATA_HOME="$root/data" \
    XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" \
    /usr/bin/bash -ec '
        umask 077
        mkdir -m 700 "$HOME"/{run,data,config,cache,profile}
        test "$(ip -o link show | wc -l)" = 1
        timeout --kill-after=10s 180s xvfb-run -a \
            -s "-screen 0 1280x900x24 -nolisten tcp" dbus-run-session -- \
            "$1" "$4/stock-capture-load.mjs" "$HOME" "$2" "$3" \
            2340de51f6d60da79201b8f9e60bd029ce27d7b4 "$5"
    ' bash "$node" "$deps" "$image" "$driver" "$digest" \
    >"$root/capture.jsonl" 2>"$root/capture.err"
stage=capture-verdict
test "$(sha256sum "$image" | cut -d' ' -f1)" = "$digest"
test "$(wc -c < "$root/capture.jsonl")" -le 16384
for label in connected-empty retained-exact-capture cleared-exact-capture; do
    test "$(grep -c '"stage":"load-role-checkpoint","label":"'"$label"'"' "$root/capture.jsonl")" -eq 1
done
test "$(grep -c '"stage":"larger-capture-verified","bytes":8388608,' "$root/capture.jsonl")" -eq 1
test "$(grep -c '"stage":"stock-generation-retired"' "$root/capture.jsonl")" -eq 1
test "$(grep -c '"stage":"stock-native-load-witness"' "$root/capture.jsonl")" -eq 1
printf 'Hosted load role observer. Rebuilt SHA-256: %s\n' "$digest"
