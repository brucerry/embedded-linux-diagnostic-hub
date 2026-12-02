#!/usr/bin/env bash
# Only call from a fresh unprivileged user/net/PID/mount namespace.
set -euo pipefail
root=$1; node=$2; git=$3; commit=$4; tree=$5; scratch=$6; mode=${7:-local}
test "$$" -eq 1
test "$(readlink /proc/self)" != ""
awk -F: 'NR>2 && $1 !~ /^[[:space:]]*lo[[:space:]]*$/ {exit 1}' /proc/net/dev
test "$(awk 'NR==1 {print $1, $3}' /proc/self/uid_map)" = '0 1'
test "$(awk 'NR==1 {print $2}' /proc/self/uid_map)" -gt 0
mount --make-rprivate /
mount --bind "$root" "$root"
mount --options remount,bind,ro "$root"
mount --bind "$scratch/out" "$root/validation"
mount --bind "$scratch/vite" "$root/node_modules/.vite-temp"
test -z "$(find "$root/validation" -maxdepth 1 -mindepth 1 -print -quit)"
if [[ "$mode" == probe ]]; then
    /usr/bin/python3 -B - "$root" <<'PYPROBE'
import os
import sys
root=sys.argv[1]
assert os.statvfs(root).f_flag & os.ST_RDONLY
assert not os.statvfs(root+'/validation').f_flag & os.ST_RDONLY
assert not os.statvfs(root+'/node_modules/.vite-temp').f_flag & os.ST_RDONLY
PYPROBE
    exec /usr/bin/python3 -B "$root/tests/fixtures/web-native-scope/supervise.py" --control
fi
exec /usr/bin/python3 -B "$root/tests/fixtures/web-native-scope/supervise.py" --web-archive-build-budget -- "$node" "$root/.github/ci/web-standalone/run.mjs" "$root" "$commit" "$tree" "$git" "$mode"
