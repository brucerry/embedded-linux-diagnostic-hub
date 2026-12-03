#!/bin/bash
set -euo pipefail
umask 077
lane=$(realpath -e "$(dirname "$0")")
source "$lane/shell-annotation.sh"
test "$#" -eq 1
test "$(id -u)" -ne 0
[[ $RUNNER_ENVIRONMENT == github-hosted && $RUNNER_OS == Linux && $RUNNER_ARCH == X64 ]]
[[ $GITHUB_EVENT_NAME == push && $GITHUB_RUN_ATTEMPT == 1 && $GITHUB_REPOSITORY == brucerry/embedded-linux-diagnostic-hub ]]
[[ $GITHUB_REF == refs/heads/ci/v060-hosted-33mib-20261204 ]]
phase=checksum
product=$(pwd -P)
source=d883ccc7af6c95bd2510eda1b1bbe9ab91bee330
want=7229b9e18d6a07f032c84497218533fc43dd5e0e7047ecb1c6d93f08b368d3db
image="$(realpath -e "$1")/Diagnostic-Hub-linux-x64.AppImage"
test "$(git rev-parse HEAD)" = "$source"
python3 -IB "$lane/../v060-appimage-exact-checksum/admit.py" --image "$image" --source "$source" --declared-sha256 "$want"
phase=fuse_prerequisites
test -c /dev/fuse && test -r /dev/fuse && test -w /dev/fuse
phase=display_prerequisites
for bin in /usr/bin/{Xvfb,xauth,xvfb-run,xprop,xwininfo,findmnt}; do test -x "$bin"; done
python3 -IB -c 'import ctypes;ctypes.CDLL("libX11.so.6");ctypes.CDLL("libXtst.so.6")'
unset WAYLAND_DISPLAY WAYLAND_SOCKET XDG_CURRENT_DESKTOP SESSION_MANAGER ELECTRON_OZONE_PLATFORM_HINT GDK_BACKEND QT_QPA_PLATFORM DISPLAY XAUTHORITY APPIMAGE_EXTRACT_AND_RUN FUSERMOUNT_PROG ELECTRON_DISABLE_SANDBOX ELECTRON_RUN_AS_NODE NODE_OPTIONS
export XDG_SESSION_TYPE=x11 GTK_USE_PORTAL=0
scratch=$(mktemp -d "$HOME/.hx.XXXXXXXX")
# Restrict all cleanup to this owned scratch. The process and mount checks must pass first.
export HUB_ROUNDTRIP_ROOT=$(mktemp -d "$scratch/session.XXXXXXXX")
export HUB_TEST_WORK="$HUB_ROUNDTRIP_ROOT" XDG_RUNTIME_DIR="$HUB_ROUNDTRIP_ROOT/runtime"
mkdir -m 700 "$XDG_RUNTIME_DIR"
export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/absent-bus" HUB_PRIVATE_DISPLAY_GUARD="$lane/display-guard.py"
phase=runtime_input_pin
timeout 25 python3 -IB "$lane/pin-runtime-inputs.py" "$image" "$want" "$scratch/runtime-inputs.json"
for mode in normal forced; do
    phase=driver
    stage_file="$scratch/$mode.stage.txt"
    run=$(mktemp -d "$HUB_ROUNDTRIP_ROOT/$mode.XXXXXXXX")
    mkdir -m 700 "$run/profile"
    export HUB_ROUNDTRIP_OUT="$run/capture-1.json"
    if ! timeout --kill-after=5 150 python3 -IB "$lane/observe-exit.py" 4 "$scratch/$mode.exit.json" -- \
        xvfb-run -a -e "$scratch/$mode.xvfb.log" bash -c 'python3 -IB "$HUB_PRIVATE_DISPLAY_GUARD" --check-only && exec node "$@"' guarded \
        --import "$product/node_modules/tsx/dist/loader.mjs" "$lane/gui.cjs" "$product" "$image" "$run" "$scratch/runtime-inputs.json" "$mode" "$scratch/$mode.receipt.json" "$stage_file" \
        >"$scratch/$mode.json" 2>"$scratch/$mode.err"; then
        printf 'Packaged diagnostic stopped (%s).\n' "$mode" >&2
        printf 'Diagnostic stopped before completion. Last phase entered (not passed):\n' >> "$GITHUB_STEP_SUMMARY"
        node "$lane/report-stage.cjs" "$mode" "$scratch/$mode.stage.txt" | tee -a "$GITHUB_STEP_SUMMARY"
        head -c 2048 "$scratch/$mode.err" >&2
        exit 1
    fi
    phase=retirement_receipt
    python3 -IB - "$scratch/$mode.exit.json" <<'PY'
import json,sys
with open(sys.argv[1]) as f:
    receipt=json.load(f)
assert receipt['noOwnedChildren'] is True and receipt['driverExit']==0
PY
    phase=timing_receipt
    printf 'Mode: %s\n' "$mode" >> "$GITHUB_STEP_SUMMARY"
    result=$(python3 -IB "$lane/check.py" "$scratch/$mode.receipt.json")
    printf '%s\n' "$result" >> "$GITHUB_STEP_SUMMARY"
    printf '::notice title=Exact AppImage timing diagnostic::mode=%s %s\n' "$mode" "$result"
done
phase=final_checksum
printf '%s  %s\n' "$want" "$image" | sha256sum -c -
phase=cleanup_owned
rm -rf -- "$scratch"
