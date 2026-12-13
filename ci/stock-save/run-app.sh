#!/usr/bin/env bash
set -euo pipefail
[[ $# == 4 && ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted &&
   $(id -u) -gt 0 ]]
root=$1 node=$2 K=$3 sha=$4
[[ $root =~ ^/home/runner/\.a\.[A-Za-z0-9]{8}$ && $sha =~ ^[a-f0-9]{64}$ ]]
cd "$root/source"
umask 077
ulimit -c 0
/usr/bin/python3 -I "$K/volume.py" "$root/native-downloads/save-fault"
app="$root/source/release/Diagnostic-Hub-linux-x64.AppImage"
test "$sha" = "$(sha256sum "$app" | cut -d' ' -f1)"
/usr/bin/xvfb-run -a --server-args='-screen 0 1440x900x24 -nolisten tcp'     /usr/bin/timeout -k 5s 125s /usr/bin/dbus-run-session -- "$node" --import tsx     tests/fixtures/stock-save-two-pairs.mts "$root" "$app"
python3 -I - "$root" <<'PY'
import os, pathlib, sys
root = sys.argv[1].encode()+b'/'
for d in pathlib.Path('/proc').iterdir():
    if not d.name.isdigit() or d.name == str(os.getpid()):
        continue
    try:
        if d.stat().st_uid == os.getuid():
            args = (d/'cmdline').read_bytes().split(b'\0')
            if not any(a.endswith(b'/run-app.sh') for a in args) and args and root in b' '.join(args):
                raise RuntimeError('Owned app process remains')
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        continue
print('independent stock-app process cleanup: no owned survivors')
PY
