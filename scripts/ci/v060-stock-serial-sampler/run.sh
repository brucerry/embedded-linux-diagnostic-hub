#!/bin/bash
set -euo pipefail
umask 077
[[ $# == 2 && $(id -u) != 0 ]]
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux && ${RUNNER_ARCH:-} == X64 ]]
[[ ${GITHUB_EVENT_NAME:-} == push && ${GITHUB_RUN_ATTEMPT:-} == 1 && ${GITHUB_REPOSITORY:-} == brucerry/embedded-linux-diagnostic-hub ]]
[[ ${GITHUB_REF:-} == refs/heads/ci/v060-stock-serial-sampler-20261204 ]]
lane=$(cd -- "$(dirname -- "$0")" && pwd -P)
product=$(realpath -e -- "$1"); image_dir=$(realpath -e -- "$2")
[[ $(git -C "$product" rev-parse HEAD) == d883ccc7af6c95bd2510eda1b1bbe9ab91bee330 ]]
test -c /dev/fuse && test -r /dev/fuse && test -w /dev/fuse
want=7229b9e18d6a07f032c84497218533fc43dd5e0e7047ecb1c6d93f08b368d3db
image="$image_dir/Diagnostic-Hub-linux-x64.AppImage"
scratch=$(mktemp -d "$HOME/.hx.XXXXXXXX")
session=$(mktemp -d "$scratch/session.XXXXXXXX")
work=$(mktemp -d "$session/normal.XXXXXXXX")
mkdir -m 700 "$session/runtime" "$work/profile" "$scratch/tmp"
python3 -IB "$lane/audit_controls.py"
python3 -IB "$lane/pin-runtime-inputs.py" "$image" "$want" "$scratch/pinned.json"
if ! env -i HOME="$HOME" PATH="$PATH" LC_ALL=C.UTF-8 TMPDIR="$scratch/tmp" XDG_SESSION_TYPE=x11 GTK_USE_PORTAL=0 \
    XDG_RUNTIME_DIR="$session/runtime" DBUS_SESSION_BUS_ADDRESS="unix:path=$session/runtime/absent-bus" \
    HUB_TEST_WORK="$session" HUB_PRIVATE_DISPLAY_GUARD="$lane/display-guard.py" HUB_ROUNDTRIP_ROOT="$session" \
    timeout --kill-after=5 165 python3 -IB "$lane/observe-exit.py" 4 "$scratch/exit.json" -- \
    xvfb-run -a -s "-screen 0 1440x1000x24 -nolisten tcp" -e "$scratch/xvfb.log" \
    bash -c 'python3 -IB "$HUB_PRIVATE_DISPLAY_GUARD" --check-only && exec node "$@"' guarded \
    "$lane/gui.cjs" "$product" "$image" "$work" 33 "$scratch/result.json" fuse "$scratch/pinned.json" \
    >"$scratch/app.log" 2>"$scratch/app.err"; then
    printf 'Serial storage comparison stopped. Last entered bounded phase:\n' >&2
    if [[ -f $work/phase ]]; then tail -n 1 "$work/phase" >&2; fi
    exit 1
fi
result=$(python3 -IB "$lane/check.py" "$scratch/result.json" "$scratch/exit.json" fuse 33 "$work/samples.json")
printf '::notice title=Stock Serial storage diagnostic::%s\n' "$result"
printf '%s  %s\n' "$want" "$image" | sha256sum -c -
