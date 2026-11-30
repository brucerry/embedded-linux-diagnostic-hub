#!/bin/bash
set -euo pipefail
umask 077
export LC_ALL=C
[[ $# -eq 0 ]]
[[ $UID == 65532 && $EUID == 65532 ]]
[[ $(stat -c '%u:%a' /work) == 65532:700 ]]
grep -Eq '^CapEff:[[:blank:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:blank:]]+1$' /proc/self/status
cd /work
[[ -z $(ls -A) ]]
tar --extract --no-same-owner --preserve-permissions --file=-
sha256sum --check --strict --status transport.sha256
[[ $(wc -l < transport.sha256) == 97 ]]
case_dir=/work/pty-home/case
mkdir -m700 "$case_dir/config" "$case_dir/data" "$case_dir/operations"
mkdir -m700 "$case_dir/operations/install"
cd "$case_dir/operations/install"
printf '%s\n' '{"appData":"/work/pty-home/case/config","dataHome":"/work/pty-home/case/data","envelope":"/work/pty-home/case/envelope-a","fixtureRoot":"/work/pty-home/case","operation":"install","schema":1,"sourceCommit":"8078fb5f83b4d87c70e9806b1f90881a5c26da05","target":"/work/pty-home/case/installed","uid":65532,"version":"0.6.0-qualification.0"}' > request.json
sha256sum request.json | cut -d' ' -f1 > request.sha256
printf '%s\n' 'Fixture checksums and ownership verified in private tmpfs.'
# Refuse insufficient reserve before any terminal prompt or consent.
/usr/bin/python3 -I -B /tmp/capacity.py
env -i HOME=/work/pty-home PATH=/usr/bin:/bin LC_ALL=C \
    /usr/bin/python3 -I -B /work/apply-probe.py --request "$PWD/request.json" --sha256 "$(cat request.sha256)"
/usr/bin/python3 -I -B /work/check-install.py /work
