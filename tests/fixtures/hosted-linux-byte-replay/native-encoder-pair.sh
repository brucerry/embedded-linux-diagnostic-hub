#!/usr/bin/env bash
set -euo pipefail
umask 077
phase=preflight
trap 'rc=$?; printf "::error title=Paired AppImage comparison failed::%s at line %s (exit %s)\n" "$phase" "$LINENO" "$rc"; exit "$rc"' ERR
test "$RUNNER_ENVIRONMENT:$RUNNER_OS:$RUNNER_ARCH" = github-hosted:Linux:X64
test "$(node -v)" = v24.22.2
control="$(realpath "$GITHUB_WORKSPACE/control")"
lane="$control/tests/fixtures/hosted-linux-byte-replay"
base=14e26d3d86eb614e60f3060896c31bbc2cc5fe4a
base_tree=90af64a6ee5b56780662294275beb8ebda6dad47
new="$(git -C "$control" rev-parse HEAD^)"
new_tree="$(git -C "$control" rev-parse "$new^{tree}")"
test "$new" != "$base"
test "$new_tree" != "$base_tree"
test "$(git -C "$control" rev-parse "$base^")" = f7be3818383035b809366438ce47b16b09df17c1
test "$(git -C "$control" rev-parse HEAD)" = "$GITHUB_SHA"
test "$(git -C "$control" rev-parse "$new^")" = "$base"
test "$(git -C "$control" rev-parse "$base^{tree}")" = "$base_tree"
test -z "$(git -C "$control" status --porcelain)"
git -C "$control" diff --check "$base" HEAD
git -C "$control" diff --name-only "$new" HEAD | python3 -c 'import sys; p=sys.stdin.read().splitlines(); assert p and all(x.startswith("tests/fixtures/hosted-linux-byte-replay/") or x==".github/workflows/v060-linux-native-encoder-pair.yml" for x in p)'
test "$(git -C "$control" diff --name-only "$base" "$new")" = "$(printf '%s\n' shared/automation-capture.ts shared/capture-writer.ts src/features/automation/capture/serial-backend.ts src/features/serial/session.ts)"
test "$(git -C "$control" show "$new:electron/capture-store.ts" | sha256sum | cut -d ' ' -f1)" = e3aceabd10debc96ba2e4c729e2f5950a73182a04ced0c0f6ee20c8bf0989437
test "$(git -C "$control" show "$new:tests/native-capture-encode-journal.test.ts" | sha256sum | cut -d ' ' -f1)" = cfb235dbdd9bd57e2e4fbd9ff122b2d40c21eb9923c8441f3a0612da7fd97199
test "$(git -C "$control" show "$new:src/features/serial/session.ts" | sha256sum | cut -d ' ' -f1)" = 51a8a2c4202216a621b894ca3a55def54ae66324ee56890c0fe3bf8ec311a2d4
test "$(git -C "$control" show "$new:shared/capture-writer.ts" | sha256sum | cut -d ' ' -f1)" = 28fb52b8d98081460009dd79b022114a988e31363d4845524be48688edd78ee9
test -x /usr/bin/cc && test -x /usr/bin/7z
test -c /dev/fuse && test -x /usr/bin/findmnt
ldconfig -p | grep -F "libX11.so.6" > /dev/null
ldconfig -p | grep -F "libXtst.so.6" > /dev/null
python3 -IB - "$lane/save-dialog-family.py" "$lane/display-guard.py" <<'PY'
import ast,sys
for name in sys.argv[1:]:
    ast.parse(open(name).read(), filename=name)
PY
for script in gui.cjs serial-workflow.cjs verify-serial.cjs serial-fixture.js attribute.cjs attribute-receipt.cjs writer-admission.cjs; do node --check "$lane/$script"; done
if ! (command -v xvfb-run && command -v Xvfb && command -v xauth && command -v xwininfo && command -v xprop); then
    sudo apt-get -o Acquire::Retries=1 update
    sudo apt-get -o Acquire::Retries=1 install -y --no-install-recommends xvfb xauth x11-utils
fi
run="$(mktemp -d "$RUNNER_TEMP/hub-encoder-pair.XXXXXXXX")"
phase=display-only-preflight
mkdir -m 700 "$run/display-preflight"
install -m 0600 /dev/null "$run/display-preflight/Xauthority"
timeout --kill-after=5s 30s python3 -IB "$lane/observe-exit.py" 5 "$run/display-preflight/exit.json" -- \
    xvfb-run -a -f "$run/display-preflight/Xauthority" -e "$run/display-preflight/stderr" \
    -s "-screen 0 1440x1000x24 -nolisten tcp" /usr/bin/xprop -root > "$run/display-preflight/root.txt"
node - "$run/display-preflight/exit.json" <<'NODE'
const a=require('node:assert/strict'),f=require('node:fs');
const receipt=JSON.parse(f.readFileSync(process.argv[2],'utf8'));
a.equal(receipt.noOwnedChildren,true);a.equal(receipt.driverExit,0);
NODE
printf 'Owned virtual display preflight passed before either package build.\n'
for kind in base new; do
    phase="build-$kind"
    printf 'Paired AppImage phase: %s\n' "$phase"
    sha="$base"; tree="$base_tree"
    if [[ "$kind" == new ]]; then sha="$new"; tree="$new_tree"; fi
    checkout="$run/$kind-checkout"
    git clone -q --no-local --no-checkout "$control" "$checkout"
    git -C "$checkout" checkout -q --detach "$sha"
    test "$(git -C "$checkout" rev-parse HEAD)" = "$sha"
    e="$run/$kind.env"; p="$run/$kind.path"
    (cd "$checkout"; GITHUB_ENV="$e" GITHUB_PATH="$p" bash "$lane/stage.sh")
    IFS= read -r entry < "$e"; IFS= read -r sdk < "$p"
    [[ "$entry" == HUB_CAPTURE_SOURCE="$HOME"/.hub-hosted-input.*/source && "$sdk" == "$HOME"/.hub-hosted-input.*/sdk/bin ]]
    source_dir="${entry#HUB_CAPTURE_SOURCE=}"
    test "$(realpath "$source_dir")" = "$source_dir"
    test "$(dirname "$source_dir")" = "$(dirname "$(dirname "$sdk")")"
    test "$(git -C "$source_dir" rev-parse HEAD)" = "$sha"
    (PATH="$sdk:$PATH" HUB_CAPTURE_SOURCE="$source_dir" HUB_LANE_TREE="$tree" HUB_LANE="$kind" bash "$lane/build-native-encoder-arm.sh")
    for name in Diagnostic-Hub-linux-x64.AppImage linux-unpacked/resources/app.asar; do
        file="$source_dir/release/$name"; test -f "$file" && test ! -L "$file"
    done
    artifact="$run/$kind-artifact"; mkdir -m 700 "$artifact"
    img="$artifact/Diagnostic-Hub-linux-x64.AppImage"
    install -m 0500 "$source_dir/release/Diagnostic-Hub-linux-x64.AppImage" "$img"
    image_sha="$(sha256sum "$img" | cut -d ' ' -f1)"
    asar_sha="$(sha256sum "$source_dir/release/linux-unpacked/resources/app.asar" | cut -d ' ' -f1)"
    printf '%s\n' "$source_dir" "$sha" "$tree" "$image_sha" "$asar_sha" > "$run/$kind.manifest"
done
for arm in base-first new-second; do
    phase="verify-$arm"
    printf 'Paired AppImage phase: %s\n' "$phase"
    kind="${arm%-*}"
    mapfile -t m < "$run/$kind.manifest"
    [[ "${#m[@]}" == 5 && "${m[3]}" =~ ^[0-9a-f]{64}$ && "${m[4]}" =~ ^[0-9a-f]{64}$ ]]
    image="$run/$kind-artifact/Diagnostic-Hub-linux-x64.AppImage"; work="$run/$arm"
    [[ "$(sha256sum "$image" | cut -d ' ' -f1)" == "${m[3]}" ]]
    mkdir -m 700 "$work" "$run/$arm-display"
    auth="$run/$arm-display/Xauthority"; install -m 0600 /dev/null "$auth"
    xerr="$run/$arm-display/xvfb.stderr"
    timeout --kill-after=5s 35s python3 -IB "$lane/probe.py" "$image" "${m[3]}" "${m[4]}"
    export HUB_REARM_PATCHED_ASAR="${m[4]}" HUB_SERIAL_ATTRIBUTION_ARM="$kind"
    status=0
    timeout --kill-after=5s 240s python3 -IB "$lane/observe-exit.py" 5 "$run/$arm-exit.json" -- \
        xvfb-run -a -f "$auth" -e "$xerr" -s "-screen 0 1440x1000x24 -nolisten tcp" \
        "$(command -v node)" --import "${m[0]}/node_modules/tsx/dist/loader.mjs" "$lane/gui.cjs" \
        "${m[0]}" "$image" "$work" "${m[3]}" --serial-native-export > "$run/$arm-gui.json" || status=$?
    if (( status != 0 )); then
        if [[ -s "$xerr" && ! -L "$xerr" ]]; then printf 'Private X11 diagnostics recorded for %s.\n' "$arm"; fi
        if [[ -f "$work/launch-stages.txt" && ! -L "$work/launch-stages.txt" && $(wc -c < "$work/launch-stages.txt") -le 1024 ]]; then
            last="$(grep -v '^serial-error-' "$work/launch-stages.txt" | tail -n 1 || true)"
            kind="$(grep '^serial-error-' "$work/launch-stages.txt" | tail -n 1 || true)"
            case "$kind" in serial-error-assertion|serial-error-timeout|serial-error-selector|serial-error-other) printf 'Owned GUI failure class for %s: %s\n' "$arm" "$kind";; esac
            if [[ "$last" =~ ^[a-z-]{2,40}$ ]]; then printf 'Last owned GUI stage for %s: %s\n' "$arm" "$last"; fi
        fi
        printf '::error title=Frozen-derived Serial workflow failed::%s (exit %s)\n' "$phase" "$status"
        exit "$status"
    fi
    test "$(sha256sum "$image" | cut -d ' ' -f1)" = "${m[3]}"
done
phase=close-evidence
node - "$run" "$base" "$base_tree" "$new" "$new_tree" <<'NODE'
const a=require('node:assert/strict'),f=require('node:fs'),p=require('node:path');
const r=process.argv[2],read=n=>JSON.parse(f.readFileSync(p.join(r,n),'utf8'));
const [base,baseTree,instrumented,instrumentedTree]=process.argv.slice(3);
const receipts={};
for(const [kind,arm,expectedSource,expectedTree] of [
    ['base','base-first',base,baseTree],['new','new-second',instrumented,instrumentedTree]]) {
const [,source,tree,appImage,asar]=f.readFileSync(p.join(r,kind+'.manifest'),'utf8').trim().split('\n');
const gui=read(arm+'-gui.json'), exit=read(arm+'-exit.json'), s=gui.serialReceipt;
a.equal(source,expectedSource);a.equal(tree,expectedTree);
a.equal(s.attributionArm,kind);
a.equal(gui.artifactSHA256,appImage); a.equal(gui.asarSHA256,asar);
for(const k of ['normalExit','chromiumSandboxEnabled','mountReleased'])a.equal(gui[k],true);
a.equal(exit.driverExit,0);a.equal(exit.noOwnedChildren,true);
a.equal(s.serialFixtureClosed,true);a.equal(s.observed,34603025);a.equal(s.bodyBytes,34603008);
a.equal(s.rawSha256,'5857c9540200d2f8795974d5a36395a1e3a5163e5029128baab19411133086d9');
for(const k of ['physicalSerialQualified','fullMemoryQualification','releaseAcceptance'])a.equal(s[k],false);
for(const k of ['captureMs','saveMs','retainedAndVerifiedMs'])a.ok(Number.isSafeInteger(s[k])&&s[k]>=0&&s[k]<=220000);
a.ok(s.retainedAndVerifiedMs+1>=s.captureMs+s.saveMs);
const phases=s.savePhasesMs;
const keys=['beforeRequest','requestThroughDialogHelper','dialogHelperThroughSavedObservation',
    'savedThroughIndependentWitness','witnessThroughFixtureRetirement'];
a.deepEqual(Object.keys(phases),keys);
for(const k of keys)a.ok(Number.isSafeInteger(phases[k])&&phases[k]>=0&&phases[k]<=220000);
a.ok(Math.abs(keys.slice(0,3).reduce((sum,k)=>sum+phases[k],0)-s.saveMs)<=2);
a.ok(Math.abs(keys.reduce((sum,k)=>sum+phases[k],s.captureMs)-s.retainedAndVerifiedMs)<=3);
const t=s.producerTiming;
a.equal(t.chunks,2113);
for(const k of ['spanMs','delayMs','enqueueMs','betweenPumpsMs'])
    a.ok(Number.isFinite(t[k])&&t[k]>=0&&t[k]<=s.captureMs+11);
a.ok(Math.abs(t.spanMs-t.delayMs-t.enqueueMs-t.betweenPumpsMs)<1);
{
    const b=s.attribution;
    a.equal(b.matchedReceiveCount,2113);a.equal(b.evidenceBytes,s.observed);
    for(const k of ['totalMs','captureWaitOverlapMs','displayWaitOverlapMs','unmatchedMs'])
        a.ok(Number.isFinite(b[k])&&b[k]>=0&&b[k]<=s.captureMs+11);
    a.ok(Math.abs(b.totalMs-t.betweenPumpsMs)<.001);
    a.ok(Math.abs(b.totalMs-b.captureWaitOverlapMs-b.displayWaitOverlapMs-b.unmatchedMs)<.001);
}
if(kind==='base')a.equal(s.writerAdmission,null);
else{
    const b=s.writerAdmission;
    a.equal(b.evidenceBytes,s.observed);a.equal(b.matchedWriterCount,2113);
    a.ok(Number.isSafeInteger(b.batchGateCount)&&b.batchGateCount>=0&&b.batchGateCount<=2113);
    for(const k of ['writerMs','batchGateMs','receiveAdmissionMs'])
        a.ok(Number.isFinite(b[k])&&b[k]>=0&&b[k]<=s.captureMs+11);
    a.ok(b.batchGateMs<=b.writerMs&&b.writerMs<=b.receiveAdmissionMs+.5);
}
receipts[kind]={source,tree,appImage,asar,...s};
}
a.notEqual(receipts.base.asar,receipts.new.asar);
a.notEqual(receipts.base.appImage,receipts.new.appImage);
a.equal(receipts.base.rawSha256,receipts.new.rawSha256);
for(const [kind,receipt] of Object.entries(receipts))
    console.log('::notice title=Paired packaged Serial writer admission '+kind+'::'+JSON.stringify(receipt));
NODE
