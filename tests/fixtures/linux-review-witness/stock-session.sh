#!/bin/busybox sh
set -eu
export XDG_RUNTIME_DIR=/home/tester/runtime
echo GUEST_REGISTRY_PRIVATE_SESSION_ENTERED
/bin/busybox timeout 6 /usr/bin/python3.13 -B /fixture/probe_guest_a11y.py
/bin/busybox timeout 14 /usr/bin/python3.13 -B /fixture/private_status_probe.py
xwininfo -root -children | grep -q '^[[:space:]]*0 children'
exec /usr/bin/python3.13 -B /fixture/launch.py
