#!/bin/busybox sh
set -eu
out=$1
case "$out" in /*/machine-id) ;; *) exit 1 ;; esac
if test -e "$out" || test -L "$out"; then exit 1; fi
id=$(/bin/busybox hexdump -n 16 -e '16/1 "%02x"' /dev/urandom)
case "$id" in *[!0-9a-f]*|'') exit 1 ;; esac
test "${#id}" -eq 32 && test "$id" != 00000000000000000000000000000000
(umask 022; set -C; printf '%s\n' "$id" > "$out")
unset id
