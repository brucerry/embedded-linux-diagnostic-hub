#!/bin/bash
set -euo pipefail
umask 077
test "$#" -eq 7
here=$(CDPATH= cd -P -- "${BASH_SOURCE[0]%/*}" && pwd -P)
base=$(realpath -e -- "$1")
future=$(realpath -e -- "$2")
app=$(realpath -e -- "$3")
node=$(realpath -e -- "$4")
pw=$(realpath -e -- "$5")
work=$(realpath -e -- "$6")
xvfb=$(realpath -e -- "$7")
test "$(id -u)" != 0 && test ! -u /usr/bin/bwrap && test ! -g /usr/bin/bwrap
test -x "$xvfb" && test -z "$(find "$work" -mindepth 1 -maxdepth 1 -print -quit)"
for binary in xauth xdpyinfo xprop xwininfo; do test -x "/usr/bin/$binary"; done
check() { printf '%s  %s\n' "$1" "$2" | sha256sum -c - >/dev/null; }
check c5d6de49768693b91a312eb697a3ef7ea359af746c59dfd7c3810d0d55f6fdb1 "$base"
check 1f7a0f84e960a4ea9797cd4941b261acd60e7c289129b1ea95c04a96b29cdec8 "$future"
check 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 "$node"
test "$("$node" -p 'require(process.argv[1]+"/package.json").version' "$pw")" = 1.63.0
printf "%s\n" inputs-verified > "$work/phase.txt"
mkdir -m0700 "$work/base" "$work/future"
name=Diagnostic-Hub-linux-x64.AppImage
install -m0500 "$base" "$work/base/$name"
install -m0400 "$future" "$work/future/$name"
cp "$here"/{update.cjs,control.py,x11_delete.py,close_updated.py} "$work/"
host_net=$(readlink /proc/self/ns/net)
timeout 92 /usr/bin/bwrap --unshare-user --unshare-net --unshare-pid --unshare-ipc --die-with-parent \
  --new-session --clearenv --setenv HOST_NETNS "$host_net" \
  --proc /proc --dev /dev --tmpfs /tmp --ro-bind /usr /usr \
  --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin \
  --ro-bind /etc/alternatives /etc/alternatives --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind /etc/fonts /etc/fonts \
  --ro-bind "$work/base" /capsule --ro-bind "$work/future" /future --ro-bind "$node" /fixture/node --ro-bind "$pw" /fixture/playwright \
  --ro-bind "$xvfb" /runtime/Xvfb --ro-bind "$app" /app --bind "$work" /work \
  --chdir /work /usr/bin/python3 -IB /work/control.py
python3 -IB - "$work/app-result.json" <<'PY'
import sys,json
p=json.load(open(sys.argv[1]))
assert (p['from'],p['to'])==('0.6.0','0.6.1')
assert p['downloads']==p['checksumCalls']==2
for x in ('invalidRejected','invalidStagingEmpty','baseUnchanged','appRelaunched','handoffConfirmed','profilePreserved','bothExtractionsRemoved'):
 assert p[x] is True
assert p['releaseAcceptance'] is False
print('Exact corrected AppImage update, checksum refusal, new-process confirmation, and cleanup passed.')
PY
