#!/usr/bin/env bash
# One scope per hosted VM. No network input to the app except its synthetic loopback device.
set -euo pipefail
umask 077
test "$(git rev-parse HEAD)" = "$HUB_CANDIDATE"
test "$GITHUB_RUN_ATTEMPT" = 1
test "$GITHUB_REPOSITORY" = brucerry/embedded-linux-diagnostic-hub
export HUB_STOCK_GATEWAY_CERT_ROOT HUB_STOCK_GATEWAY_ROOT HUB_STOCK_GATEWAY_ARCHIVE HUB_STOCK_GATEWAY_SHA256
executable=''
check_lab_file() {
    node --input-type=module - "$1" <<'JS'
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {stagedAssetHash} from './tests/fixtures/staged-workload.ts';
const name=process.argv[2];
const {sha256}=await stagedAssetHash(name);
const checksum=await readFile(name+'.sha256','utf8');
assert.equal(checksum.trimEnd(),sha256+'  '+path.basename(name));
console.log(sha256);
JS
}
case "$HUB_SCOPE" in
    linux-folder)
        asset="$PWD/release/Diagnostic-Hub-linux-x64.tar.gz"
        check_lab_file "$asset" >/dev/null
        dest=$(mktemp -d "$RUNNER_TEMP/stock-folder.XXXXXXXX")
        tar --no-same-owner --no-same-permissions -xzf "$asset" -C "$dest"
        executable="$dest/Diagnostic-Hub-linux-x64/AppRun";;
    linux-appimage)
        asset="$PWD/release/Diagnostic-Hub-linux-x64.AppImage"
        chmod 0700 "$asset"
        executable="$asset";;
    win32-x64)
        physical=$(node -e 'const f=require("node:fs"),p=require("node:path");console.log(f.realpathSync.native(f.mkdtempSync(p.join(process.env.RUNNER_TEMP,"hub-native-"))))')
        export TEMP="$physical" TMP="$physical" TMPDIR="$physical"
        asset=$(cygpath -w "$PWD/release/Diagnostic-Hub.exe")
        executable="$asset";;
    darwin-arm64|darwin-x64)
        asset="$PWD/release/Diagnostic-Hub-macos-${HUB_SCOPE#darwin-}.zip"
        executable="${HUB_TEST_EXECUTABLE:?}"
        test -f "$executable"
        export HUB_MACOS_SAMPLER="$RUNNER_TEMP/hub-process-table"
        xcrun clang -Wall -Wextra -Werror -O2 scripts/ci/shipping-macos-processes.c -o "$HUB_MACOS_SAMPLER";;
    chromium|firefox|webkit|gateway)
        asset="$PWD/release/Diagnostic-Hub-Web-0.6.0.zip"
        HUB_STOCK_GATEWAY_ARCHIVE="$PWD/release/Diagnostic-Hub-Gateway-0.6.0.tar.gz"
        HUB_STOCK_GATEWAY_SHA256=$(check_lab_file "$HUB_STOCK_GATEWAY_ARCHIVE")
        HUB_STOCK_GATEWAY_ROOT=$(mktemp -d "$RUNNER_TEMP/shipping-gateway.XXXXXXXX")
        HUB_STOCK_GATEWAY_CERT_ROOT=$(mktemp -d "$RUNNER_TEMP/hub-tls.XXXXXXXX")
        tar -xzf "$HUB_STOCK_GATEWAY_ARCHIVE" -C "$HUB_STOCK_GATEWAY_ROOT"
        (cd "$HUB_STOCK_GATEWAY_ROOT" && npm ci --omit=optional --ignore-scripts --no-audit --no-fund &&
            node "$GITHUB_WORKSPACE/scripts/verify-shipping-ssh2.cjs")
        openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 \
            -addext subjectAltName=IP:127.0.0.1 -keyout "$HUB_STOCK_GATEWAY_CERT_ROOT/key.pem" \
            -out "$HUB_STOCK_GATEWAY_CERT_ROOT/cert.pem" 2>/dev/null;;
    *) exit 2;;
esac
export HUB_STAGED_SHA256
HUB_STAGED_SHA256=$(check_lab_file "$asset")
mkdir -p validation/shipping
run_shipping_scope() {
    node --import tsx tests/shipping-soak.mts "$HUB_SCOPE" "$HUB_GC" "$HUB_PURPOSE" "$1" "$asset" "validation/shipping/${2:-$1}" "$executable"
}
if [ "$RUNNER_OS" = Linux ]; then
    test -n "$DISPLAY"
    fluxbox >"$RUNNER_TEMP/fluxbox.log" 2>&1 &
    wm=$!
    trap 'kill "$wm" 2>/dev/null || true; wait "$wm" || true' EXIT
fi
node --import tsx tests/check-shipping-sampler.mts
run_shipping_scope 250ms
if [ "$HUB_PURPOSE" = calibration ]; then
    run_shipping_scope disabled
fi

if [ "$HUB_PURPOSE" = enforcement ] || [ "${HUB_REHEARSE_CONTROLS:-0}" = 1 ]; then
    test "$HUB_PURPOSE" != calibration
    mkdir validation/shipping/controls
    for control in js buffer listener timer pin; do
        HUB_CONTROL="$control" run_shipping_scope 250ms "controls/$control"
    done
fi
