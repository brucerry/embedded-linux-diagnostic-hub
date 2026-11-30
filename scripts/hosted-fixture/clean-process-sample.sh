#!/bin/bash
# A runtime-only, unprivileged and networkless process visibility smoke.
set -euo pipefail
export LC_ALL=C
shopt -s nullglob
[[ $EUID == 65532 && $UID == 65532 ]]
[[ $(uname -m) == x86_64 ]]
grep -Fx 'VERSION_ID="26.04"' /etc/os-release >/dev/null
grep -Eq '^CapEff:[[:blank:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:blank:]]+1$' /proc/self/status
[[ $(stat -c %u /proc) == 0 ]]
[[ $(stat -c %u /) == 0 ]]
/usr/bin/sleep 3 &
peer=$!
self=$$
# Include one other process with the same UID without collecting or printing
# process paths or identities. The diagnostic child exits on its own.
[[ -n $(readlink "/proc/$peer/exe") ]]
before=(/proc/[1-9]*)
[[ ${#before[@]} -le 32 ]]
matched=0
for d in "${before[@]}"; do
    [[ ${d##*/} =~ ^[1-9][0-9]*$ ]] || continue
    [[ $(stat -c %u "$d") == "$UID" ]] || continue
    p=$(readlink "$d/exe")
    [[ $p == /* ]]
    [[ ${d##*/} == "$self" || ${d##*/} == "$peer" ]]
    matched=$((matched + 1))
done
after=(/proc/[1-9]*)
[[ ${before[*]} == "${after[*]}" && $matched == 2 ]]
wait "$peer"
printf '%s\n' 'Clean nonroot proc visibility passed for two owned processes; no installer or app executed.'
