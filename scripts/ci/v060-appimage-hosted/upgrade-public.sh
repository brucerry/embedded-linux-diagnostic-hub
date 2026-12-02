#!/bin/bash
set -euo pipefail
umask 077
test "$#" -eq 2
test "$(git rev-parse HEAD)" = 2192dccd5eb17772f632e64d27ead4a6698a51d1
image=$(realpath -e "$1")
test -f "$image" && test ! -L "$1"
hex=$2
[[ $hex =~ ^[0-9a-f]{64}$ ]]
printf '%s  %s\n' "$hex" "$image" | sha256sum -c -
bytes=$(stat -c %s "$image")
work=$(mktemp -d /tmp/hub-up.XXXXXXXX)
mkdir -m 700 "$work/home" "$work/tmp" "$work/evidence"
base="$work/base.AppImage"
base_hash=3339454477d34f9d548d0199be3ff28a57239c0391f73698b1ca91d013962826
curl --silent --show-error --fail --location --proto '=https' --proto-redir '=https' --max-redirs 4 --max-time 70 --max-filesize 122803284 --output "$base" \
  'https://github.com/brucerry/embedded-linux-diagnostic-hub/releases/download/v0.5.2/Diagnostic-Hub-linux-x64.AppImage'
test "$(stat -c '%s' "$base")" = 122803284
printf '%s  %s\n' "$base_hash" "$base" | sha256sum -c -
chmod 0700 "$base"
node -e 'console.log(JSON.stringify({platform:"linux",baseExecutable:process.argv[1],futureExecutable:process.argv[2],baseVersion:"0.5.2",nextVersion:"0.6.0"}))' "$base" "$image" > "$work/fixture.json"
lane=$(CDPATH= cd -P -- "${BASH_SOURCE[0]%/*}" && pwd -P)
printf '%s  %s\n' c3e2685457c833d641f3b19f1fda9ea3246f349e75e68cbb01286f01c2886710 tests/desktop-update-smoke.ts | sha256sum -c -
git diff --quiet HEAD --
mkdir "$work/src"
git archive HEAD | tar -x -C "$work/src"
ln -s "$(realpath node_modules)" "$work/src/node_modules"
python3 -IB "$lane/project-upgrader.py" "$work/src/tests/desktop-update-smoke.ts"
cd "$work/src"
env -i PATH="$PATH" HUB_NATURAL_CLOSE_SCRIPT="$lane/natural-close.py" HOME="$work/home" TMPDIR="$work/tmp" LANG=C.UTF-8 \
    HUB_UPDATE_FIXTURE="$work/fixture.json" HUB_FEATURE_EVIDENCE="$work/evidence" HUB_TEST_SANDBOX=1 APPIMAGE_EXTRACT_AND_RUN=1 \
    timeout --kill-after=5 145 xvfb-run -a node node_modules/tsx/dist/cli.mjs tests/desktop-update-smoke.ts | tee "$work/test.log"
python3 -IB - "$work" "$base_hash" "$hex" "$bytes" <<'PY'
import json,sys
from pathlib import Path
work=Path(sys.argv[1])
r=json.loads((work/'evidence/linux-handoff-proof.json').read_bytes())
assert r['previousVersion']=='0.5.2' and r['currentVersion']=='0.6.0'
assert r['sha256']==sys.argv[3] and r['bytes']==int(sys.argv[4])
assert r['handoffConfirmed'] is True and r['reportMode']=='smart' and r['sandbox'] is True
assert r['publicReleaseMutated'] is False and r['physicalPortsOpened']==0
assert not list((work/'tmp').glob('hub-native-update-*')), 'temporary updater profile remains'
leftover=sorted((work/'tmp').glob('appimage_extracted_*'))
assert len(leftover)==1 and leftover[0].is_dir() and not leftover[0].is_symlink()
close=json.loads((work/'evidence/normal-close.json').read_bytes())
assert close['kind']=='public-upgrade-normal-close' and close['remainingVersion']=='0.5.2'
assert close['remainingExtractionCount']==1 and close['appRetired'] is True and close['runtimeRetired'] is True
assert close['candidateExtractionRemoved'] is True and close['normalWindowClose'] is True
assert close['releaseAcceptance'] is False
assert 'preserved profile and trusted loopback SSH.' in (work/'test.log').read_text()
print(json.dumps({'kind':'hosted-public-appimage-upgrade','from':'0.5.2','to':'0.6.0',
                  'publicSHA256':sys.argv[2],'candidateSHA256':sys.argv[3],
                  'chromiumSandbox':True,'mode':'extract-and-run','profileRemoved':True,'extractionDirectoriesRemaining':len(leftover),
                  'handoffConfirmed':True,'normalClose':close,'releaseAcceptance':False},sort_keys=True))
PY
printf '%s  %s\n' "$hex" "$image" | sha256sum -c -
