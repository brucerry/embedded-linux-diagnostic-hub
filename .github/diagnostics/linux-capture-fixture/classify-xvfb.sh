#!/usr/bin/env bash
set -euo pipefail
[[ $# == 2 && -f $1 && ! -L $1 && -f $2 && ! -L $2 ]]
classify() {
  if grep -Eiq 'server is already active|X server already running|unable to establish any listening sockets' "$2"; then
    echo HUB_XVFB_DISPLAY_BUSY
  elif grep -Eiq 'xauth:.*(error|unable|timeout|not found)|xauth command not found|authority file.*(permission denied|cannot)' "$1" "$2"; then
    echo HUB_XVFB_XAUTH_FAILURE
  elif grep -Eiq 'Xvfb failed to start|no screens found|could not open default font' "$1" "$2"; then
    echo HUB_XVFB_SERVER_START_FAILURE
  elif grep -Eiq 'mktemp:|temporary directory.*(permission denied|no space)|no space left on device' "$1" "$2"; then
    echo HUB_XVFB_TEMP_FAILURE
  else
    echo HUB_XVFB_UNCLASSIFIED
  fi
}
classify "$@"
