#!/usr/bin/env bash
set -euo pipefail
# Source-only preflight. Never run this launcher on personal or self-hosted machines.
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux && ${RUNNER_ARCH:-} == X64 ]] || { echo 'disposable GitHub Linux runner required' >&2; exit 64; }
umask 077
[[ ${RUNNER_TEMP:-} = /* && $(realpath -- "$RUNNER_TEMP") == "$RUNNER_TEMP" ]]
[[ $(id -u) -gt 0 && $(id -un) =~ ^[a-z][a-z0-9_-]{0,30}$ ]]
src=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")/volume.py")
[[ $(sha256sum "$src" | cut -d' ' -f1) == 51727bb7dc4e3abf5222da2eff5b03110ab3942d3eadc60161492f7c87629c94 ]]
work=$(mktemp -d "$RUNNER_TEMP/.a.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
base="$work/native-downloads/save-fault"
mkdir -m 700 "$work/native-downloads" "$base" "$base/full" "$base/retry"
sudo --non-interactive unshare --mount --propagation private     /usr/bin/bash -s -- "$base" "$(id -u)" "$(id -g)" "$(id -un)" "$src" <<'ROOT'
set -euo pipefail
base=$1; uid=$2; gid=$3; owner=$4; probe=$5
[[ $uid =~ ^[1-9][0-9]*$ && $gid =~ ^[0-9]+$ && $owner =~ ^[a-z][a-z0-9_-]{0,30}$ ]]
target="$base/full"
[[ $(realpath -- "$target") == "$target" && -d $target && -z $(ls -A "$target") ]]
! mountpoint -q -- "$target"
mount -t tmpfs -o "size=128k,mode=0700,uid=$uid,gid=$gid,nosuid,nodev,noexec" tmpfs "$target"
trap 'umount -- "$target"' EXIT
[[ $(findmnt -n -r -o FSTYPE --mountpoint "$target") == tmpfs ]]
runuser -u "$owner" -- /usr/bin/python3 -I "$probe" "$base"
ROOT
! mountpoint -q -- "$base/full"
[[ -z $(ls -A "$base/full") && -z $(ls -A "$base/retry") ]]
echo 'private-volume preflight complete; no app launched'
