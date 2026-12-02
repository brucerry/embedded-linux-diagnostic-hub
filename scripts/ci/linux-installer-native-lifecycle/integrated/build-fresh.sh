#!/bin/bash
# Build-only Git-to-private-tar pipeline. No source file overlays, app execution or uploads.
set -euo pipefail
umask 077
test "$#" -eq 8
repo=$1; sdk=$2; base=$3; deps=$4; manifest=$5; ssh_inputs=$6; out=$7; workflow=$8
here=$(cd -- "${BASH_SOURCE[0]%/*}" && pwd -P)
test -d "$out" && test -z "$(find "$out" -mindepth 1 -print -quit)"
pin() { printf '%s  %s\n' "$1" "$2" | sha256sum -c - >/dev/null; }
commit=0f7ccb896f837d9551e374ec358a647166e263b6
tree=1cf0328dfaa290b0a89d89011892d458af94d8cc
test "$(git -C "$repo" rev-parse "$commit^{tree}")" = "$tree"
git -C "$repo" archive --format=tar "$commit" > "$out/source.tar"
pin 611b7a6d35237487168e767c68da23e4feb45dd9f51cc6529d383d7e08f1d968 "$out/source.tar"
pin 10ca8c82400051f161fc9316bbfa029a545a2ff0035b42467507cd0c050fed5a "$manifest"
mkdir "$out/fresh" "$out/ssh" "$out/assembly"
tar --no-same-permissions -xf "$out/source.tar" -C "$out/fresh"
cp -a "$sdk" "$out/sdk"; chmod go-w "$out/sdk/include"
n="$out/sdk/bin/node"
pin 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 "$n"
d="$out/fresh"; cp -a --reflink=auto "$deps" "$d/node_modules"
check_deps() { python3 -IB "$here/verify-compiler-inputs.py" "$d/node_modules" "$manifest"; }
check_deps
mkdir -p "$d/node_modules/.vite-temp"
sandbox=(/usr/bin/bwrap --unshare-net --unshare-pid --die-with-parent --clearenv --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --bind "$d" "$d" --ro-bind "$d/node_modules" "$d/node_modules" --tmpfs "$d/node_modules/.vite-temp" --chdir "$d" --setenv PATH /usr/bin:/bin --setenv LANG C.UTF-8 --setenv TZ UTC --setenv HOME "$d" --setenv CI true --setenv NPM_CONFIG_OFFLINE true --setenv NPM_CONFIG_IGNORE_SCRIPTS true)
"${sandbox[@]}" "$n" scripts/ci/linux-tracked-desktop-preview/compile.mjs > "$out/desktop.out"
"${sandbox[@]}" "$n" node_modules/vite/bin/vite.js build > "$out/renderer.out" 2>&1
netns=$(readlink /proc/self/ns/net)
/usr/bin/sudo -n /usr/bin/unshare --net -- /usr/bin/setpriv --reuid="$(id -u)" --regid="$(id -g)" --clear-groups --no-new-privs -- /usr/bin/env -i PATH=/usr/bin:/bin LANG=C HOME="$d" /bin/bash -c 'test "$(/usr/bin/readlink /proc/self/ns/net)" != "$1"; shift; exec "$@"' _ "$netns" "$n" "$d/scripts/build-linux-native.mjs" --output-dir "$d/dist-linux-native" > "$out/native.out"
check_deps
python3 -IB "$here/stage-ssh.py" "$workflow/scripts/ci/linux-installer-rebuild/pins.json" "$ssh_inputs" "$out/ssh" > "$out/ssh.json"
pin ef36c8ba58d0425c4b772017554131689877aa5f50a2ac4dcc9e2a65ab2fa0f0 "$out/ssh.json"
a="$out/assembly"
/usr/bin/bwrap --unshare-net --unshare-pid --die-with-parent --clearenv --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --bind "$a" "$a" --chdir "$a" --setenv PATH /usr/bin:/bin --setenv LANG C --setenv LC_ALL C --setenv TZ UTC /bin/bash "$here/assemble.sh"  "$n" "$out/source.tar" "$base" "$d" "$d" "$out/ssh" "$here/appdir-readback.json" "$a" "$workflow"
