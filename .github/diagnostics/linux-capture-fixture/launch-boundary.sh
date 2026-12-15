#!/usr/bin/env bash
set -u
(($#>=2)) || exit 64
phase=$1; shift
case "$phase" in xvfb|dbus|node) ;; *) exit 64;; esac
printf 'HUB_LAUNCH_ENTER %s\n' "$phase" >&2
if "$@"; then
  printf 'HUB_LAUNCH_EXIT %s 0\n' "$phase" >&2
else
  rc=$?
  printf 'HUB_LAUNCH_EXIT %s %s\n' "$phase" "$rc" >&2
  exit "$rc"
fi
