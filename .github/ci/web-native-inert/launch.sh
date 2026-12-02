#!/usr/bin/env bash
set -euo pipefail
b=$1
d=$2
bubblewrap=$3
test "$(id -u)" -ne 0
test -f "$bubblewrap" && test -x "$bubblewrap" && test ! -u "$bubblewrap" && test ! -g "$bubblewrap"
printf '%s  %s\n' ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e "$b/chrome-headless-shell" | sha256sum -c --status
mkdir -m 700 "$d"
printf 'sandbox:x:%s:%s:Sandbox:/tmp:/bin/sh\n' "$(id -u)" "$(id -g)" >"$d/passwd"
printf 'sandbox:x:%s:\n' "$(id -g)" >"$d/group"
printf 'hosts: files\npasswd: files\ngroup: files\n' >"$d/nsswitch.conf"
printf '127.0.0.1 localhost\n::1 localhost\n' >"$d/hosts"
timeout --kill-after=2s 16s "$bubblewrap" --unshare-all --die-with-parent --new-session \
 --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
 --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
 --ro-bind "$b" /browser --ro-bind "$d/passwd" /etc/passwd --ro-bind "$d/group" /etc/group \
 --ro-bind "$d/nsswitch.conf" /etc/nsswitch.conf --ro-bind "$d/hosts" /etc/hosts \
 --clearenv --setenv PATH /usr/bin --setenv HOME /tmp --setenv LANG C.UTF-8 \
 --chdir /tmp -- /usr/bin/python3 -I -B -c '
import json, os, socket, subprocess
assert os.getuid() != 0
fields = dict(line.split(":",1) for line in open("/proc/self/status") if ":" in line)
assert int(fields["CapEff"].strip(),16) == 0
assert list(socket.if_nameindex()) == [(1,"lo")]
for family in ("-4","-6"):
    assert json.loads(subprocess.check_output(["/usr/bin/ip","-j",family,"route","show","table","main"],timeout=2)) == []
seccomp = int(fields["Seccomp"].strip())
filters = int(fields["Seccomp_filters"].strip())
assert seccomp in (0,1,2) and filters >= 0
print("same-wrapper ordinary control: seccomp_mode=%d filters=%d" % (seccomp,filters), file=__import__("sys").stderr, flush=True)
os.execv("/browser/chrome-headless-shell",["/browser/chrome-headless-shell","--headless","--user-data-dir=/tmp/profile","--disable-background-networking","--no-first-run","--no-default-browser-check","--dump-dom","data:text/html,%3Ctitle%3EHub%20inert%20sandbox%20probe%3C%2Ftitle%3E"])
'
