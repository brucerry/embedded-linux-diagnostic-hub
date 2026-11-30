#!/bin/bash
set -euo pipefail
umask 077
export LC_ALL=C
[[ $UID == 65532 && $EUID == 65532 ]]
[[ $# -eq 1 && ( $1 == refuse || $1 == admit ) ]]
[[ $(stat -c '%u:%a' /work) == 65532:700 ]]
grep -Eq '^CapEff:[[:blank:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:blank:]]+1$' /proc/self/status
cd /work
[[ -z $(ls -A) ]]
tar --extract --no-same-owner --preserve-permissions --file=-
sha256sum --check --strict --status transport.sha256
[[ $(wc -l < transport.sha256) == 95 ]]
rc=0
/usr/bin/python3 -I -B /tmp/capacity.py || rc=$?
if [[ $1 == refuse ]]; then
  [[ $rc == 42 ]]
else
  [[ $rc == 0 ]]
fi
[[ ! -e /work/pty-home/case/installed && ! -L /work/pty-home/case/installed ]]
printf 'Expected %s capacity result observed; no fixture executable ran.\n' "$1"
