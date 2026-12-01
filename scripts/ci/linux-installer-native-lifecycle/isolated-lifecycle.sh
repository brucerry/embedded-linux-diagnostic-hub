#!/bin/bash
# Build-only fixture boundary. The product's ownership checks remain active.
set -euo pipefail
test "$#" -ge 3
uid=$1; gid=$2; shift 2
[[ "$uid" =~ ^[1-9][0-9]*$ && "$gid" =~ ^[1-9][0-9]*$ ]]
test "$(stat -c %u /proc)" = 0
outer_pidns=$(readlink /proc/self/ns/pid)
outer_netns=$(readlink /proc/self/ns/net)
exec /usr/bin/sudo -n /usr/bin/unshare --net --pid --fork --mount-proc -- \
    /usr/bin/setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs -- \
    /usr/bin/env -i PATH=/usr/bin:/bin /bin/bash -c '
    set -euo pipefail
    test "$(readlink /proc/self/ns/pid)" != "$1"
    test "$(readlink /proc/self/ns/net)" != "$2"
    test "$(stat -c %u /proc)" = 0
    shift 2
    exec "$@"
' _ "$outer_pidns" "$outer_netns" "$@"
