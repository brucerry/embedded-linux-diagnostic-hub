#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux && ${RUNNER_ARCH:-} == X64 ]] || exit 64
[[ ${RUNNER_TEMP:-} = /* && $(realpath -- "$RUNNER_TEMP") == "$RUNNER_TEMP" && $(id -u) -gt 0 ]]
for x in Xvfb xauth xprop xwininfo unzip node curl; do command -v "$x" >/dev/null;done
umask 077
K=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")")
repo=$(realpath -- "$1"); node_path=$(realpath -- "$(command -v node)")
work=$(mktemp -d "$RUNNER_TEMP/.a.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
build="$work/build"; mkdir -m 700 "$build"
bash "$K/build-kit.sh" "$repo" "$build"
D="$work/test"; mkdir -m 700 "$D"; inner=$(mktemp -d "$D/.a.XXXXXXXX")
base="$inner/native-downloads/save-fault"
mkdir -m 700 "$inner/native-downloads" "$base"
round1= round2=
case "${HUB_RUN_OWNED_SAVE_CYCLES:-single}" in
    single) mkdir -m 700 "$base/full" "$base/retry" ;;
    two)
        round1=$(openssl rand -hex 16); round2=$(openssl rand -hex 16)
        [[ $round1 =~ ^[0-9a-f]{32}$ && $round2 =~ ^[0-9a-f]{32}$ && $round1 != "$round2" ]]
        for round in "$round1" "$round2"; do
            mkdir -m 700 "$base/$round" "$base/$round/full" "$base/$round/retry"
        done ;;
    *) exit 64 ;;
esac
zip="$work/electron.zip"
curl --proto '=https' --proto-redir '=https' --silent --show-error --fail --location --max-redirs 3 --connect-timeout 15 --max-time 150 --output "$zip" 'https://github.com/electron/electron/releases/download/v44.5.1/electron-v44.5.1-linux-x64.zip'
printf '%s\n' "5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5  $zip" | sha256sum -c -
python3 - "$zip" <<'PY'
import stat,sys,zipfile
from pathlib import PurePosixPath
with zipfile.ZipFile(sys.argv[1]) as z:
    rows=z.infolist(); assert len(rows)==72 and len({x.filename for x in rows})==72
    assert sum(x.file_size for x in rows)<512*1024*1024
    for r in rows:
        p=PurePosixPath(r.filename); assert not p.is_absolute() and '..' not in p.parts and '\\' not in r.filename
        assert not stat.S_ISLNK(r.external_attr>>16)
PY
unzip -q "$zip" -d "$inner/runtime"
printf '%s\n' "9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b  $inner/runtime/electron" | sha256sum -c -
mv "$inner/runtime/electron" "$inner/runtime/diagnostic-hub"
if [[ -e "$inner/runtime/resources/app.asar" ]]; then
    # Do not assume an upstream ASAR, or overwrite any existing file.
    echo 'unexpected upstream app.asar' >&2; exit 65
fi
cp "$build/app.asar" "$inner/runtime/resources/app.asar"
sudo --non-interactive unshare --mount --propagation private /usr/bin/bash -s -- "$base" "$(id -u)" "$(id -g)" "$(id -un)" "$K" "$inner" "$build" "$node_path" "$round1" "$round2" <<'ROOT'
set -euo pipefail
base=$1; uid=$2; gid=$3; owner=$4; K=$5; inner=$6; build=$7; node=$8
[[ $uid =~ ^[1-9][0-9]*$ && $gid =~ ^[0-9]+$ && $owner =~ ^[a-z][a-z0-9_-]{0,30}$ && $base == "$inner/native-downloads/save-fault" ]]
round1=$9; round2=${10}
if [[ -z $round1 && -z $round2 ]]; then
    targets=("$base/full")
else
    [[ $round1 =~ ^[0-9a-f]{32}$ && $round2 =~ ^[0-9a-f]{32}$ && $round1 != "$round2" ]]
    targets=("$base/$round1/full" "$base/$round2/full")
fi
mounted=()
cleanup_mounts() {
    local failed=0 n
    for ((n=${#mounted[@]}-1;n>=0;n--)); do
        umount -- "${mounted[n]}" || failed=1
    done
    return "$failed"
}
trap 'rc=$?; cleanup_mounts || rc=1; exit "$rc"' EXIT
for target in "${targets[@]}"; do
    [[ $(realpath -- "$target") == "$target" && -d $target && -z $(ls -A "$target") ]]
    if mountpoint -q -- "$target"; then exit 65; fi
    mount -t tmpfs -o "size=128k,mode=0700,uid=$uid,gid=$gid,nosuid,nodev,noexec" tmpfs "$target"
    mounted+=("$target")
    [[ $(findmnt -n -r -o FSTYPE --mountpoint "$target") == tmpfs ]]
done
runuser -u "$owner" -- env -i PATH=/usr/bin:/bin GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted HUB_SAVE_ROUND_ONE="$round1" HUB_SAVE_ROUND_TWO="$round2" /usr/bin/bash "$K/run-app.sh" "$inner" "$build" "$node"
ROOT
if [[ -z $round1 && -z $round2 ]]; then cleanup_targets=("$base/full"); else cleanup_targets=("$base/$round1/full" "$base/$round2/full"); fi
for target in "${cleanup_targets[@]}"; do
    if mountpoint -q -- "$target"; then exit 65; fi
    [[ -z $(ls -A "$target") ]]
done
echo 'private volume unmounted; no public artifact uploaded'
