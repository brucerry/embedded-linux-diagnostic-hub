#!/bin/bash
set -euo pipefail
lane=$(cd -- "$(dirname -- "$0")" && pwd)
work=$(mktemp -d /tmp/hub-exit-preflight.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
for mode in normal forced; do
    timeout 5 python3 -IB "$lane/observe-exit.py" 2 "$work/$mode-1.exit.json" -- python3 -IBc 'print("clean")'
done
python3 -IB "$lane/check-owned-exit.py" "$work"
bad=0
timeout 5 python3 -IB "$lane/observe-exit.py" 1 "$work/failing.json" -- python3 -IBc 'raise SystemExit(7)' || bad=$?
test "$bad" = 3
test ! -e "$work/failing.json"
retained=0
timeout 5 python3 -IB "$lane/observe-exit.py" 0 "$work/retained.json" -- python3 -IBc 'import os,time
if os.fork()==0:
    os.setsid()
    time.sleep(0.5)' || retained=$?
test "$retained" = 4
test ! -e "$work/retained.json"
printf '{"driverExit":false,"noOwnedChildren":true,"adoptedChildrenReaped":0,"releaseAcceptance":false}\n' >"$work/forced-1.exit.json"
if python3 -IB "$lane/check-owned-exit.py" "$work" >"$work/refused.out" 2>"$work/refused.err"; then exit 1; fi
test ! -s "$work/refused.out"
grep -F 'invalid owned-exit receipt' "$work/refused.err"
