#!/bin/bash
set -euo pipefail
umask 077
export LC_ALL=C
mode=${1:-review}
[[ $mode == review || $mode == cancel ]]
[[ $UID == 65532 && $EUID == 65532 ]]
[[ $(stat -c '%u:%a' /work) == 65532:700 ]]
grep -Eq '^CapEff:[[:blank:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:blank:]]+1$' /proc/self/status
cd /work
[[ -z $(ls -A) ]]
tar --extract --no-same-owner --preserve-permissions --file=-
sha256sum --check --strict --status transport.sha256
[[ $(wc -l < transport.sha256) == 95 ]]
case_dir=/work/pty-home/case
mkdir -m700 "$case_dir/config" "$case_dir/data" "$case_dir/operations"
mkdir -m700 "$case_dir/operations/install"
cd "$case_dir/operations/install"
printf '%s\n' '{"appData":"/work/pty-home/case/config","dataHome":"/work/pty-home/case/data","envelope":"/work/pty-home/case/envelope-a","fixtureRoot":"/work/pty-home/case","operation":"install","schema":1,"sourceCommit":"8078fb5f83b4d87c70e9806b1f90881a5c26da05","target":"/work/pty-home/case/installed","uid":65532,"version":"0.6.0-qualification.0"}' > request.json
sha256sum request.json | cut -d' ' -f1 > request.sha256
printf '%s\n' 'Fixture checksums and ownership verified in private tmpfs.'
if [[ $mode == cancel ]]; then
    env -i HOME=/work/pty-home PATH=/usr/bin:/bin LC_ALL=C \
        /usr/bin/python3 -I -B /work/cancel-probe.py --request "$PWD/request.json" --sha256 "$(cat request.sha256)"
    /usr/bin/python3 -I -B - <<'PY_INNER'
import hashlib,json,pathlib
result=json.loads(pathlib.Path("pty-result.json").read_bytes())
transcript=pathlib.Path("pty-original.bin").read_bytes()
assert result["operation"]=="install" and result["helperExit"]==1
assert all(result[x] is True for x in ("waitpidObserved","ptyEOF","cancelSent","noSignals"))
assert result["consentSent"] is False
assert result["transcriptBytes"]==len(transcript) and hashlib.sha256(transcript).hexdigest()==result["transcriptSHA256"]
assert b"Linux setup cancelled before changes." in transcript
PY_INNER
else
    env -i HOME=/work/pty-home PATH=/usr/bin:/bin LC_ALL=C ELECTRON_RUN_AS_NODE=1 \
        "$case_dir/envelope-a/app/diagnostic-hub" /work/review-probe.cjs /work
    grep -Fq '"inspected":true' no-consent-readback.json
    grep -Fq '"described":true' no-consent-readback.json
    grep -Fq '"promptMatched":true' no-consent-readback.json
    grep -Fq '"slotActivity":"inactive"' no-consent-readback.json
    grep -Fq '"affirmativeConsent":false' no-consent-readback.json
    grep -Fq '"unchanged":true' no-consent-readback.json
fi
[[ ! -e $case_dir/installed && ! -L $case_dir/installed ]]
[[ -z $(ls -A "$case_dir/config") && -z $(ls -A "$case_dir/data") ]]
printf 'No target or profile changes after %s check. No application launch or installation.\n' "$mode"
