#!/usr/bin/env bash
set -euo pipefail
[[ $# == 3 && ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && $(id -u) -gt 0 ]] || exit 64
D=$(realpath -- "$1"); B=$(realpath -- "$2"); NODE=$(realpath -- "$3")
K=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")")
cd "$D"; umask 077; ulimit -c 0
[[ $(stat -c '%u:%a' "$D") == "$(id -u):700" && -x $NODE && -x ./runtime/diagnostic-hub ]]
stage=volume; P=; V=
cleanup() {
    rc=$?
    if [[ -n $P && $(readlink "/proc/$P/exe" 2>/dev/null || :) == "$D/runtime/diagnostic-hub" ]]; then
        kill -TERM "$P" 2>/dev/null || true
        for _ in {1..25}; do kill -0 "$P" 2>/dev/null || break; sleep .05; done
        if [[ $(readlink "/proc/$P/exe" 2>/dev/null || :) == "$D/runtime/diagnostic-hub" ]]; then kill -KILL "$P" 2>/dev/null || true; fi
        wait "$P" 2>/dev/null || true
    fi
    if [[ -n $V ]]; then kill "$V" 2>/dev/null || true;wait "$V" 2>/dev/null || true;fi
    if ((rc)); then printf 'test stopped at %s\n' "$stage" >&2; fi
}
trap cleanup EXIT
round1=${HUB_SAVE_ROUND_ONE:-}; round2=${HUB_SAVE_ROUND_TWO:-}
save_mode=single
if [[ -z $round1 && -z $round2 ]]; then
    python3 -I "$K/volume.py" "$D/native-downloads/save-fault"
else
    [[ $round1 =~ ^[0-9a-f]{32}$ && $round2 =~ ^[0-9a-f]{32}$ && $round1 != "$round2" ]]
    save_mode=owned-cycles
    H1="$D/native-downloads/save-fault/$round1/full"; H2="$D/native-downloads/save-fault/$round2/full"
    [[ $(stat -c '%d' "$H1") != "$(stat -c '%d' "$H2")" ]]
    python3 -I "$K/volume.py" "$D/native-downloads/save-fault/$round1" "$round1"
    python3 -I "$K/volume.py" "$D/native-downloads/save-fault/$round2" "$round2"
fi
stage=seed
mkdir -m 700 profile q h;mkdir -m 700 h/run
"$NODE" "$B/helpers/seed-canary.cjs" "$D/profile" >seed.json
ID=$(python3 -c 'import json; print(json.load(open("seed.json"))["id"])')
CH=$(openssl rand -hex 32); cookie=$(openssl rand -hex 16)
stage=display
touch xs; xauth -f xs add :0 . "$cookie" >/dev/null
Xvfb -displayfd 3 -nolisten tcp -auth "$D/xs" -screen 0 1280x900x24 3>disp >xlog 2>&1 & V=$!
for _ in {1..80};do [[ -s disp ]] && break; sleep .05;done
[[ $(cat disp) =~ ^[0-9]+$ ]]
export DISPLAY=":$(cat disp)" XAUTHORITY="$D/xc"; touch xc; xauth -f xc add "$DISPLAY" . "$cookie" >/dev/null
stage=app
env -i PATH=/usr/bin:/bin HOME="$D/h" USER="$(id -un)" LANG=C.UTF-8 DISPLAY="$DISPLAY" XAUTHORITY="$XAUTHORITY" XDG_RUNTIME_DIR="$D/h/run" HUB_QUIT_BRIDGE_ROOT="$D/q" HUB_QUIT_BRIDGE_CHALLENGE="$CH" HUB_PRODUCT_NATIVE_EXIT="$D/exit.json" HUB_PRODUCT_NATIVE_DOWNLOADS="$D/native-downloads" HUB_PRIVATE_ONE_SAVE_ID="$ID" HUB_PRIVATE_SAVE_FAULT=1 HUB_PRODUCT_NATIVE_SAVE_MODE="$save_mode" HUB_SAVE_ROUND_ONE="$round1" HUB_SAVE_ROUND_TWO="$round2" "$D/runtime/diagnostic-hub" --user-data-dir="$D/profile" >applog 2>&1 & P=$!
ticks=$(python3 -c 'import sys;print(open("/proc/"+sys.argv[1]+"/stat").read().rsplit(") ",1)[1].split()[19])' "$P")
stage=save-receipt
for _ in {1..285};do [[ -s q/save.json ]] && break;kill -0 "$P" 2>/dev/null||break;sleep .2;done
[[ -s q/save.json ]]; app_phase=$(python3 -c 'import json;print(json.load(open("q/save.json")).get("phase",""))')
if [[ $app_phase =~ ^[a-z-]{1,24}$ ]]; then printf 'native Save phase: %s\n' "$app_phase";fi
[[ $app_phase == recovered ]]
stage=independent-save
HUB_CHECK_CHALLENGE="$CH" HUB_SAVE_ROUND_ONE="$round1" HUB_SAVE_ROUND_TWO="$round2" python3 -I "$K/witness.py" "$D" "$P" "$ticks"
stage=sandbox
python3 -I "$K/renderer-witness.py" "$D" "$P" "$ticks"
stage=window
W=
while read -r cand; do
    if xprop -id "$cand" _NET_WM_PID 2>/dev/null | grep -q "= $P$" && xwininfo -id "$cand" | grep -q 'Map State: IsViewable'; then W=$cand;break;fi
done < <(xwininfo -root -tree | awk '$1 ~ /^0x[0-9a-f]+$/ {print $1}')
[[ -n $W ]]
stage=quit
python3 -I "$K/close.py" "$W"
for _ in {1..150};do [[ -s q/barrier.json ]] && break; sleep .05;done
[[ -s q/barrier.json ]]
HUB_CHECK_CHALLENGE="$CH" "$NODE" - "$D" "$P" "$B/helpers/quit-verdict.cjs" <<'NODE'
const fs=require('node:fs'),a=require('node:assert/strict');
const [d,p,helper]=process.argv.slice(2), token=process.env.HUB_CHECK_CHALLENGE;
const v=JSON.parse(fs.readFileSync('q/barrier.json','utf8'));
a.equal(v.pid,+p);a.equal(v.archive,d+'/runtime/resources/app.asar');a.equal(v.challenge,token);a.equal(v.packaged,true);a.equal(v.ready,true);a.ok(!v.error&&!v.released);
require(helper).verifyQuit(v.snapshot);
fs.writeFileSync('q/ack-ready',token,{flag:'wx',mode:0o600});fs.renameSync('q/ack-ready','q/ack');
NODE
for _ in {1..100};do kill -0 "$P" 2>/dev/null||break;sleep .05;done
! kill -0 "$P" 2>/dev/null
wait "$P"; P=
"$NODE" - "$B/helpers/quit-verdict.cjs" <<'NODE'
const fs=require('node:fs'),x=JSON.parse(fs.readFileSync('exit.json','utf8'));require(process.argv[2]).verifyQuit(x.snapshot);
NODE
python3 - "$D" <<'PY'
from pathlib import Path
import os,sys
exe=Path(sys.argv[1])/'runtime/diagnostic-hub'
for d in Path('/proc').iterdir():
    if not d.name.isdigit():continue
    try: hit=Path(os.readlink(d/'exe'))==exe
    except OSError:continue
    if hit:raise SystemExit('owned process remains')
PY
echo 'packaged diagnostic recovered exact bytes and quit normally'
