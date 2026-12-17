#!/bin/bash
set -euo pipefail
export TZ=UTC LC_ALL=C
shopt -s nullglob
packages=(/case/product/release/*.AppImage)
test "${#packages[@]}" = 1
p="${packages[0]}"
test -f "$p" && test ! -L "$p"
test "$(stat -c %s -- "$p")" -le 130000000
printf '%s  %s\n' 4bb0e01998142e07d0b79d7030832f631d6878e90a4544bd064d7acb4a0fee86 /case/observe/packed-reference.txt | sha256sum -c --status -
printf '%s  %s\n' 2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d runtime | { read -r expected _; test "$(head -c 944632 -- "$p" | sha256sum | cut -d ' ' -f1)" = "$expected"; }
work="$(mktemp -d /case/scratch/packed.XXXXXXXX)"
trap 'rm -f -- "$work/list"; rmdir -- "$work"' EXIT
(ulimit -f 128; timeout 30 /opt/hub-unsquashfs -processors 1 -lln -full-precision -UTC -o 944632 "$p" >"$work/list")
timeout 60 python3 -IB /case/observe/packed.py /case/observe/packed-reference.txt "$work/list" "$p" /opt/hub-unsquashfs /case/observe/packed-content.sha256
