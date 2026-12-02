#!/usr/bin/env bash
set -euo pipefail
fixture=$1
stage=$2
helper=$3
node=$4
identity=$5
archive=$6
expected=$7
printf '%s  %s\n' 52d999bc69ee212064e8a77a21f8b60a2c9b1b336da4595363665c7e867f6a43 "$archive" | sha256sum -c --status
test "$(id -u)" -ne 0
test -x "$helper" && test ! -u "$helper" && test ! -g "$helper"
printf '%s  %s\n' ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e "$stage/chrome-headless-shell" | sha256sum -c --status
mkdir -m 700 "$identity"
printf 'sandbox:x:%s:%s:Sandbox:/tmp:/bin/sh\n' "$(id -u)" "$(id -g)" >"$identity/passwd"
printf 'sandbox:x:%s:\n' "$(id -g)" >"$identity/group"
printf 'hosts: files\npasswd: files\ngroup: files\n' >"$identity/nsswitch.conf"
printf '127.0.0.1 localhost\n::1 localhost\n' >"$identity/hosts"
timeout --kill-after=2s 23s "$helper" --unshare-all --as-pid-1 --die-with-parent --new-session \
 --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
 --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
 --ro-bind "$expected" /expected.json --ro-bind "$archive" /input.zip --ro-bind "$stage" /browser --ro-bind "$fixture" /fixture --ro-bind "$node" /node \
 --ro-bind "$identity/passwd" /etc/passwd --ro-bind "$identity/group" /etc/group \
 --ro-bind "$identity/nsswitch.conf" /etc/nsswitch.conf --ro-bind "$identity/hosts" /etc/hosts \
 --clearenv --setenv PATH /usr/bin --setenv HOME /tmp --setenv LANG C.UTF-8 \
 --chdir /tmp -- /usr/bin/python3 -I -B /fixture/supervise.py
