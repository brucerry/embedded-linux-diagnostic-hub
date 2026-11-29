#!/usr/bin/env bash
set -euo pipefail
root=$1; cache=$2; vite=$3; shift 3
test "$$" = 1
awk -F: 'NR>2 && $1 !~ /^[[:space:]]*lo[[:space:]]*$/ {exit 1}' /proc/net/dev
test "$(awk 'NR==1 {print $1, $3}' /proc/self/uid_map)" = '0 1'
test "$(awk 'NR==1 {print $2}' /proc/self/uid_map)" -gt 0
mount --make-rprivate /
mount --bind "$root" "$root"
mount --options remount,bind,ro "$root"
mount --bind "$cache" "$vite"
grep -F " $root " /proc/self/mountinfo | grep -q ' ro,'
exec "$@"
