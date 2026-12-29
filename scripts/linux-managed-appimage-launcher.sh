#!/bin/bash -p
set -euo pipefail
umask 077

fail() { printf 'Diagnostic Hub: %s\n' "$*" >&2; exit 1; }
(( UID > 0 && UID == EUID && $# == 0 )) || fail 'Run the installed launcher as your normal desktop user.'

launcher=$(/usr/bin/realpath -- "$0") || fail 'The installed launcher cannot be resolved.'
[[ $launcher == "$(/usr/bin/realpath -ms -- "$0")" ]] || fail 'The installed launcher path is aliased.'
root=${launcher%/*}
image="$root/Diagnostic-Hub-linux-x64.AppImage"
[[ -f $image && ! -L $image && -x $image ]] || fail 'The installed AppImage is missing. Use verified setup to repair it.'

scratch=$(/usr/bin/mktemp -d /tmp/dh-ai.XXXXXXXX) || fail 'Private AppImage extraction is unavailable.'
trap '/usr/bin/rmdir -- "$scratch" 2>/dev/null || true' EXIT
unset APPDIR APPIMAGE ELECTRON_RUN_AS_NODE ELECTRON_NO_SANDBOX NODE_OPTIONS NODE_PATH LD_PRELOAD LD_LIBRARY_PATH
export TMPDIR="$scratch" APPIMAGE_EXTRACT_AND_RUN=1 DIAGNOSTIC_HUB_MANAGED_APPIMAGE_SCRATCH="$scratch"
"$image" --appimage-extract-and-run
