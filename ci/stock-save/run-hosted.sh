#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted &&
   ${RUNNER_OS:-} == Linux && ${RUNNER_ARCH:-} == X64 && $(id -u) -gt 0 ]]
[[ $# == 1 && $1 == "$GITHUB_WORKSPACE" && $1 == "$(realpath "$1")" ]]
PS=3c8cb44003206ac19e6fba68f16b738a251d6931
PT=b11acac9a96223a56fa38d72e83a13f356772895
K="$1/ci/stock-save"
test "$(git -C "$1" rev-parse 'HEAD^')" = "$PS"
test "$(git -C "$1" rev-parse "$PS^{tree}")" = "$PT"
test -z "$(git -C "$1" status --porcelain --untracked-files=all)"
test "$(command -v node)" = "$HUB_PRIVATE_NODE"
for t in Xvfb dbus-run-session findmnt; do command -v "$t" >/dev/null; done
umask 022
root=$(mktemp -d "$HOME/.a.XXXXXXXX")
mkdir -m 700 "$root/profile" "$root/native-downloads" "$root/home" "$root/runtime" "$root/tmp"
mkdir -m 700 "$root/native-downloads/save-fault"
mkdir -m 700 "$root/native-downloads/save-fault/"{full,retry}
mkdir "$root/source"
git -C "$1" archive "$PS" | tar -x -C "$root/source"
cd "$root/source"
test "$(git hash-object package-lock.json)" = 308bc9e8e01cd9cbba160d3cf3e0981af6eb5fa5
export NODE_DISABLE_COMPILE_CACHE=1
export npm_config_cache="$root/npm" electron_config_cache="$root/electron" ELECTRON_BUILDER_CACHE="$root/builder"
npm ci --ignore-scripts --no-audit --no-fund
node scripts/verify-shipping-ssh2.cjs
node <<'NODE'
const a=require('node:assert/strict'),f=require('node:fs'),c=require('node:crypto');
a.equal(require('./node_modules/electron/package.json').version,'44.5.1');
a.equal(require('./node_modules/electron/checksums.json')['electron-v44.5.1-linux-x64.zip'],'5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5');
a.equal(c.createHash('sha256').update(f.readFileSync('node_modules/electron/install.js')).digest('hex'),'3b9e0c3c9070edbdb732dc05ed23c6f1c6b7a404bd623033a2f0b71052534e93');
NODE
ELECTRON_INSTALL_PLATFORM=linux ELECTRON_INSTALL_ARCH=x64 node node_modules/electron/install.js
timeout 360 npm run package:linux
timeout 120 npm run verify:linux
app="$root/source/release/Diagnostic-Hub-linux-x64.AppImage"
as="$root/source/release/linux-unpacked/resources/app.asar"
sha=$(sha256sum "$app" | cut -d' ' -f1)
as_sha=$(sha256sum "$as" | cut -d' ' -f1)
test -s "$app"; test -s "$as"
# Test modules appear only after the regular package has already been built.
for f in stock-save-two-pairs.mts stock-save-evidence.mjs seed-canary.ts read-sealed-canary.ts; do
    test ! -e "tests/fixtures/$f"
    cp "$K/$f" "tests/fixtures/$f"
done
node --import tsx tests/fixtures/seed-canary.ts "$root/profile" > "$root/canary.json"
uid=$(id -u) gid=$(id -g) owner=$(id -un)
sudo --non-interactive unshare --mount --propagation private /usr/bin/bash -s -- "$root" "$uid" "$gid" "$owner" "$K" "$HUB_PRIVATE_NODE" "$sha" <<'ROOT'
set -euo pipefail
[[ $# == 7 ]]
root=$1; uid=$2; gid=$3; owner=$4; K=$5; node=$6; sha=$7
[[ $root =~ ^/home/runner/\.a\.[A-Za-z0-9]{8}$ && $uid =~ ^[1-9][0-9]*$ &&
   $gid =~ ^[0-9]+$ && $owner == runner && $node == /home/runner/*/bin/node && $sha =~ ^[a-f0-9]{64}$ ]]
base="$root/native-downloads/save-fault"
target="$base/full"
test "$(realpath "$target")" = "$target"
test "$(stat -c '%u:%a' "$target")" = "$uid:700"
! mountpoint -q -- "$target"
mount -t tmpfs -o "size=128k,mode=0700,uid=$uid,gid=$gid,nosuid,nodev,noexec" tmpfs "$target"
trap 'umount -- "$target"' EXIT
test "$(findmnt -n -r -o FSTYPE --mountpoint "$target")" = tmpfs
runuser -u "$owner" -- env -i PATH=/usr/bin:/bin HOME="$root/home" USER="$owner" LOGNAME="$owner"     GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted     XDG_RUNTIME_DIR="$root/runtime" TMPDIR="$root/tmp"     /usr/bin/bash "$K/run-app.sh" "$root" "$node" "$K" "$sha"
ROOT
! mountpoint -q -- "$root/native-downloads/save-fault/full"
test "$sha" = "$(sha256sum "$app" | cut -d' ' -f1)"
printf '::notice title=Stock Linux native Save fault diagnostic::source=%s appImageSHA256=%s asarSHA256=%s pairs=2 memoryQualification=false releaseAcceptance=false\n' "$PS" "$sha" "$as_sha"
