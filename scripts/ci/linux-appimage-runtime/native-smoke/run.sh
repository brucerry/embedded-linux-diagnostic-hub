#!/bin/bash
set -euo pipefail
umask 077
test "$#" -eq 4
here=$(CDPATH= cd -P -- "${BASH_SOURCE[0]%/*}" && pwd -P)
image=$(realpath -e -- "$1")
app=$(realpath -e -- "$2")
work=$(realpath -e -- "$3")
xvfb=$(realpath -e -- "$4")
test "$(id -u)" != 0
test -x "$xvfb" && test ! -u /usr/bin/bwrap && test ! -g /usr/bin/bwrap
test -z "$(find "$work" -mindepth 1 -maxdepth 1 -print -quit)"
python3 -IB "$here/../../linux-appimage-runtime-admission.py" "$image" > "$work/input-receipt.json"
python3 -IB - "$work/input-receipt.json" <<'PY'
import json,sys
p=json.load(open(sys.argv[1]))
assert p['sha256']=='20486ab2bdc09a40caf6cec3666bd7485e1f5548fa3c67e98071a3dfbb6fd50a'
PY
mkdir -m0700 "$work/capsule"
install -m0500 "$image" "$work/capsule/Diagnostic-Hub-linux-x64.AppImage"
cp "$here"/{app_smoke.py,control.py,x11_delete.py} "$work/"
host_net=$(readlink /proc/self/ns/net)
timeout 48 /usr/bin/bwrap --unshare-user --unshare-net --unshare-pid --unshare-ipc --die-with-parent \
    --new-session --clearenv --setenv HOST_NETNS "$host_net" \
    --proc /proc --dev /dev --tmpfs /tmp --ro-bind /usr /usr \
    --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin \
    --ro-bind /etc/alternatives /etc/alternatives --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind /etc/fonts /etc/fonts \
    --ro-bind "$work/capsule" /capsule --ro-bind "$xvfb" /runtime/Xvfb --ro-bind "$app" /app --bind "$work" /work \
    --chdir /work /usr/bin/python3 -IB /work/control.py
python3 -IB - "$work/app-result.json" <<'PY'
import json, sys
p = json.load(open(sys.argv[1]))
assert p['appImageDigest']=='20486ab2bdc09a40caf6cec3666bd7485e1f5548fa3c67e98071a3dfbb6fd50a'
for name in ('extractAndRun','extractionRemoved','normal_close_exit','input_hashes_unchanged','native_renderer_sandbox'):
    assert p[name] is True
assert p['releaseAcceptance'] is False
print('Exact native extract-and-run, renderer sandbox, normal close and cleanup passed.')
PY
