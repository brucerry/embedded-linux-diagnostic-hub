#!/bin/bash
set -euo pipefail
umask 077
[[ $# == 2 && $(id -u) != 0 ]]
lane=$(cd -- "$(dirname -- "$0")" && pwd -P)
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux && ${RUNNER_ARCH:-} == X64 ]]
[[ ${GITHUB_EVENT_NAME:-} == push && ${GITHUB_RUN_ATTEMPT:-} == 1 && ${GITHUB_REPOSITORY:-} == brucerry/embedded-linux-diagnostic-hub ]]
[[ ${GITHUB_REF:-} == refs/heads/ci/v060-desktop-transport-fuse-20261204 ]]
product=$(realpath -e -- "$1"); image_dir=$(realpath -e -- "$2")
readonly source=d883ccc7af6c95bd2510eda1b1bbe9ab91bee330
readonly want=3029cbedd145f2a49bfa249edbc65245a8920badeaf1fd5a7aeaba72ee449f57
test "$(git -C "$product" rev-parse HEAD)" = "$source"
test -c /dev/fuse && test -r /dev/fuse && test -w /dev/fuse
image="$image_dir/Diagnostic-Hub-v060-transport-review.AppImage"
scratch=$(mktemp -d "$HOME/.hx.XXXXXXXX")
ln -s "$product" "$scratch/frozen-source"
for kind in bulk interruption; do
    cp -a "$lane/$kind" "$scratch/$kind"
    ln -s "$product/node_modules" "$scratch/$kind/node_modules"
done
# Catch fixture resolution errors before a display or SSH peer is started.
node --import "$product/node_modules/tsx/dist/loader.mjs" --input-type=module -e '
    import { pathToFileURL } from "node:url";
    const fixture = await import(pathToFileURL(process.argv[1]).href);
    if (typeof fixture.gatewayFixture !== "function") process.exit(2);
' -- "$scratch/interruption/gateway-interruption.ts"
node "$scratch/interruption/ssh-provenance.cjs" "$product" "$image_dir/readback/resources/app.asar"
python3 -IB "$scratch/interruption/pin-runtime-inputs.py" "$image" "$want" "$scratch/pinned.json"
for case in bulk-normal bulk-forced remote cancel; do
    case "$case" in
        bulk-*) kind=bulk; mode=${case#bulk-}; fault=none ;;
        *) kind=interruption; mode=normal; fault=$case ;;
    esac
    session=$(mktemp -d "$scratch/session.XXXXXXXX")
    work=$(mktemp -d "$session/$mode.XXXXXXXX")
    helper="$scratch/$kind"
    mkdir -m 700 "$session/runtime" "$work/profile" "$session/tmp"
    stage="$scratch/$case.stage"
    if ! env -i HOME="$HOME" PATH="$PATH" LC_ALL=C.UTF-8 TMPDIR="$session/tmp" XDG_SESSION_TYPE=x11 GTK_USE_PORTAL=0 \
        XDG_RUNTIME_DIR="$session/runtime" DBUS_SESSION_BUS_ADDRESS="unix:path=$session/runtime/absent-bus" \
        HUB_TEST_WORK="$session" HUB_PRIVATE_DISPLAY_GUARD="$helper/display-guard.py" \
        HUB_ROUNDTRIP_ROOT="$session" HUB_ROUNDTRIP_OUT="$work/capture-1.json" HUB_OWNED_INTERRUPT="$fault" \
        timeout --kill-after=5 150 python3 -IB "$helper/observe-exit.py" 4 "$scratch/$case.exit.json" -- \
        xvfb-run -a -s "-screen 0 1440x1000x24 -nolisten tcp" -e "$scratch/$case.xvfb.log" \
        bash -c 'python3 -IB "$HUB_PRIVATE_DISPLAY_GUARD" --check-only && exec node "$@"' guarded \
        --import "$product/node_modules/tsx/dist/loader.mjs" "$helper/gui.cjs" "$product" "$image" "$work" \
        "$scratch/pinned.json" "$mode" "$scratch/$case.receipt.json" "$stage" >"$scratch/$case.log" 2>"$scratch/$case.err"; then
        printf 'Mounted review case %s stopped before completion.\n' "$case" >&2
        if [[ -f $stage ]]; then tail -n 1 "$stage" >&2; fi
        exit 1
    fi
    node "$lane/receipt.cjs" "$scratch" "$case"
done
node "$lane/receipt.cjs" "$scratch"
printf '%s  %s\n' "$want" "$image" | sha256sum -c -
