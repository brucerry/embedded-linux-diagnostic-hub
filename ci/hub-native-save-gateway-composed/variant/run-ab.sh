#!/usr/bin/env bash
set -euo pipefail
[[ $# == 4 && ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && $(id -u) -gt 0 ]]
work=$1 src=$2 node=$3 dist=$4
V=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")")
[[ -d $work && $(realpath -- "$work") == "$work" && ${work##*/} =~ ^\.hub-aggregate\.[A-Za-z0-9]{8}$ && "$src" == "$work/source" && "$dist" == "$work/electron" ]]
seed=$(mktemp -d "$work/.filterab.XXXXXXXX")
b=$(mktemp -d "$work/.filterab.XXXXXXXX")
p=$(mktemp -d "$work/.filterab.XXXXXXXX")
umask 077
mkdir -m 700 "$seed/profile"
cd "$src"
timeout --kill-after=5 90 "$node" --import tsx tests/fixtures/seed-filtered-json-ab.mts "$seed/profile"
[[ -z $(find "$seed/profile" -mindepth 1 ! \( -type f -o -type d \) -print -quit) ]]
for root in "$b" "$p"; do
    cp -a -- "$seed/profile" "$root/profile"
    mkdir -m 700 "$root/home" "$root/home/run" "$root/native-downloads"
    diff -qr -- "$seed/profile" "$root/profile"
done
for arm in baseline one-pass; do
    root=$b; if [[ $arm == one-pass ]]; then root=$p; fi
    "$node" "$V/prepare.mjs" "$arm" "$src"
    env -i PATH="/usr/bin:/bin:$(dirname "$node")" LANG=C.UTF-8 HOME="$root/home" XDG_RUNTIME_DIR="$root/home/run" \
      ELECTRON_OVERRIDE_DIST_PATH="$dist" GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted HUB_FILTERED_JSON_AB=1 \
      timeout --kill-after=15 290 xvfb-run -a "$node" --import tsx tests/fixtures/run-filtered-json-ab.mts "$root" "$arm" > "$root/result.json"
    [[ -s "$root/result.json" ]]
done
python3 - "$b/result.json" "$p/result.json" <<'PY'
import json,re,sys
rows=[]
for n,arg in enumerate(sys.argv[1:]):
    with open(arg,encoding='utf8') as f:
        raw=f.read(4097)
        assert len(raw)<=4096
    row=json.loads(raw)
    assert set(row)=={'arm','bytes','sha','elapsedMs','exceedsPriorObservation','qualification'}
    assert row['arm']==('baseline','one-pass')[n]
    assert type(row['bytes']) is int and 33*1024**2<row['bytes']<65*1024**2
    assert isinstance(row['sha'],str) and re.fullmatch('[0-9a-f]{64}',row['sha'])
    assert type(row['elapsedMs']) is int and 0<row['elapsedMs']<=35000
    assert row['exceedsPriorObservation'] is (row['elapsedMs']>10000)
    assert row['qualification'] is False
    rows.append(row)
b,p=rows
assert (b['bytes'],b['sha'])==(p['bytes'],p['sha']),'Packaged report parity mismatch'
print(f"::notice title=Packaged filtered JSON calibration::Baseline {b['elapsedMs']} ms; one-pass {p['elapsedMs']} ms; exact bytes {b['bytes']}; both clean; qualification false.")
PY
