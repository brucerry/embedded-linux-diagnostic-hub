#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux && ${RUNNER_ARCH:-} == X64 ]] || exit 64
[[ ${RUNNER_TEMP:-} = /* && $(realpath -- "$RUNNER_TEMP") == "$RUNNER_TEMP" && $(id -u) -gt 0 ]]
umask 077
K=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")")
repo=$(realpath -- "$1"); node=$(realpath -- "$(command -v node)")
mode=${2:-single}
[[ $# -le 2 && ( $mode == single || $mode == paired || $mode == ordinary || $mode == filtered-ab || $mode == native-read-quota || $mode == composed-quota || $mode == native-user-cancel || $mode == composed-owned ) ]]
for bin in curl unzip xauth xvfb-run openssl; do command -v "$bin" >/dev/null; done
git -C "$repo" rev-parse --verify 84eaa2f27949c3964950bea0f371b512aab75d91 >/dev/null
[[ $(git -C "$repo" rev-parse '84eaa2f27949c3964950bea0f371b512aab75d91^{tree}') == e7fc38f30ae099fb966899d8881c383d4e77393b ]]
work=$(mktemp -d "$RUNNER_TEMP/.hub-aggregate.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
S="$work/source"; mkdir -m 700 "$S"
git -C "$repo" archive 84eaa2f27949c3964950bea0f371b512aab75d91 | tar -xf - -C "$S"
cp "$K"/../hub-native-save/overlay/* "$S/tests/fixtures/"
cp "$K"/../hub-native-save-memory-host/overlay/* "$S/tests/fixtures/"
cp "$K"/overlay/* "$S/tests/fixtures/"
cd "$S"
printf '%s\n' '8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d  package-lock.json' | sha256sum -c -
npm ci --ignore-scripts --no-audit --no-fund
[[ $(node_modules/.bin/esbuild --version) == 0.28.2 ]]
node --import tsx tests/fixtures/run-frozen-gateway-owned-host-probe.mts
node --import tsx tests/fixtures/test-composed-serial-search-tail.mts
node --import tsx tests/fixtures/test-native-empty-export-refusal.mts
node tests/fixtures/test-native-profile-disk.mjs
if [[ $mode == composed-quota || $mode == composed-owned ]]; then
    node --import tsx tests/fixtures/test-composed-quota-plan.mts
fi
if [[ $mode == native-user-cancel || $mode == composed-owned ]]; then
    bash "$K/variant/owned-export/prepare.sh" "$S"
    node --import tsx --test tests/capture-plain-text.test.ts tests/capture-search-unicode.test.ts tests/fixtures/test-native-frame-canonical.mts
    node tests/fixtures/test-native-report-timeout-witness.mjs
    node tests/fixtures/test-native-cycle-phase-timing.mjs
    node --import tsx tests/fixtures/test-serial-calibrated-pacer.mts
    node --import tsx tests/fixtures/compile-native-user-cancel-prototype.mts
fi
root=$(mktemp -d "$work/.a.XXXXXXXX")
mkdir -m 700 "$root/profile" "$root/home" "$root/home/run" "$root/native-downloads"
tokens=()
if [[ $mode != ordinary && $mode != filtered-ab && $mode != native-read-quota && $mode != composed-quota && $mode != native-user-cancel && $mode != composed-owned ]]; then
mkdir -m 700 "$root/native-downloads/save-fault"
first=$(openssl rand -hex 16)
second=''
[[ $first =~ ^[0-9a-f]{32}$ ]]
if [[ $mode == paired ]]; then
    second=$(openssl rand -hex 16)
    [[ $second =~ ^[0-9a-f]{32}$ && $second != "$first" ]]
fi
tokens=("$first")
if [[ $mode == paired ]]; then tokens+=("$second"); fi
for token in "${tokens[@]}"; do
    folder="$root/native-downloads/save-fault/$token"
    mkdir -m 700 "$folder" "$folder/full" "$folder/retry"
done
fi
zip="$work/electron.zip"; dist="$work/electron"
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
unzip -q "$zip" -d "$dist"
printf '%s\n' "9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b  $dist/electron" | sha256sum -c -
if [[ $mode == native-read-quota || $mode == native-user-cancel ]]; then
    test_entry=run-native-filtered-read-failure.mts
    export_probe=0
    if [[ $mode == native-user-cancel ]]; then
        test_entry=run-native-user-cancel-prototype.mts
        export_probe=1
    fi
    quota=$(mktemp -d "$work/.filterab.XXXXXXXX")
    mkdir -m 700 "$quota/profile" "$quota/home" "$quota/home/run" "$quota/native-downloads"
    HUB_FILTERED_QUOTA_SEED=1 timeout --kill-after=5 30 "$node" --import tsx tests/fixtures/seed-filtered-json-ab.mts "$quota/profile"
    env -i PATH="/usr/bin:/bin:$(dirname "$node")" LANG=C.UTF-8 HOME="$quota/home" XDG_RUNTIME_DIR="$quota/home/run" \
      ELECTRON_OVERRIDE_DIST_PATH="$dist" GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted HUB_TEST_OWNED_EXPORT="$export_probe" \
      timeout --kill-after=15 260 xvfb-run -a "$node" --import tsx "tests/fixtures/$test_entry" "$quota"
    exit
fi
if [[ $mode == filtered-ab ]]; then
    bash "$K/variant/run-ab.sh" "$work" "$S" "$node" "$dist"
    exit
fi
if [[ $mode == ordinary || $mode == composed-quota || $mode == composed-owned ]]; then
    entry=run-native-ordinary-timing.mts
    display_wrapper=()
    owned_probe=0
    if [[ $mode == composed-quota || $mode == composed-owned ]]; then
        entry=run-native-composed-quota.mts
        display_wrapper=(bash "$K/variant/with-test-window-manager.sh")
    fi
    if [[ $mode == composed-owned ]]; then
        entry=run-native-composed-owned.mts
        owned_probe=1
    fi
    [[ ! -e "$root/native-downloads/save-fault" && ! -L "$root/native-downloads/save-fault" ]]
    env -i PATH="/usr/bin:/bin:$(dirname "$node")" LANG=C.UTF-8 HOME="$root/home" XDG_RUNTIME_DIR="$root/home/run" \
        ELECTRON_OVERRIDE_DIST_PATH="$dist" GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted HUB_PRODUCT_ORDINARY_SIZING=1 HUB_TEST_OWNED_EXPORT="$owned_probe" \
        timeout --kill-after=15 340 xvfb-run -a "${display_wrapper[@]}" "$node" --import tsx "tests/fixtures/$entry" "$root"
    exit
fi
sudo --non-interactive unshare --mount --propagation private /usr/bin/bash -s -- "$root" "$mode" "$first" "$second" "$(id -u)" "$(id -g)" "$(id -un)" "$node" "$S" "$dist" <<'MOUNT'
set -euo pipefail
root=$1 mode=$2 first=$3 second=$4 uid=$5 gid=$6 owner=$7 node=$8 source=$9 dist=${10}
[[ $uid =~ ^[1-9][0-9]*$ && $gid =~ ^[0-9]+$ && $owner =~ ^[a-z][a-z0-9_-]{0,30}$ ]]
[[ $root = /* && $(realpath "$root") == "$root" && ${root##*/} =~ ^\.a\.[A-Za-z0-9]{8}$ ]]
[[ $first =~ ^[0-9a-f]{32}$ ]]
tokens=("$first")
args=("$root" "$first")
if [[ $mode == paired ]]; then
    [[ $second =~ ^[0-9a-f]{32}$ && $first != "$second" ]]
    tokens+=("$second"); args+=("$second")
    entry=tests/fixtures/run-native-gateway-save-paired-diagnostic.mts
    limit=420
else
    [[ $mode == single && -z $second ]]
    entry=tests/fixtures/run-native-gateway-save-composed-diagnostic.mts
    limit=245
fi
mounted=()
cleanup() {
    local rc=$? i
    trap - EXIT
    for ((i=${#mounted[@]}-1;i>=0;i--)); do
        umount -- "${mounted[i]}" || rc=1
    done
    exit "$rc"
}
trap cleanup EXIT
for token in "${tokens[@]}"; do
    folder="$root/native-downloads/save-fault/$token"
    full="$folder/full"
    for dir in "$folder" "$full" "$folder/retry"; do
        [[ -d "$dir" && $(realpath "$dir") == "$dir" && $(stat -c %u:%a "$dir") == "$uid:700" ]]
    done
    [[ -z $(ls -A -- "$full") && -z $(ls -A -- "$folder/retry") ]]
    if mountpoint -q -- "$full"; then exit 65; fi
    mount -t tmpfs -o "size=128k,mode=0700,uid=$uid,gid=$gid,nosuid,nodev,noexec" tmpfs "$full"
    mounted+=("$full")
    [[ $(findmnt -n -r -o FSTYPE --mountpoint "$full") == tmpfs ]]
done
cd "$source"
runuser -u "$owner" -- env -i PATH="/usr/bin:/bin:$(dirname "$node")" LANG=C.UTF-8 HOME="$root/home" XDG_RUNTIME_DIR="$root/home/run" \
    ELECTRON_OVERRIDE_DIST_PATH="$dist" GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted \
    timeout --kill-after=15 "$limit" xvfb-run -a "$node" --import tsx "$entry" "${args[@]}"
MOUNT
for token in "${tokens[@]}"; do
    full="$root/native-downloads/save-fault/$token/full"
    if mountpoint -q -- "$full"; then exit 65; fi
    [[ -z $(ls -A -- "$full") ]]
done
echo 'Guarded native memory-host diagnostic volumes retired.'
