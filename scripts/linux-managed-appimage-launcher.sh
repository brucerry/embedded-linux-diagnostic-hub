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
# This runtime can retain the entire extracted application even on exit 0. Hold
# the private directory open and compare its identity before removing our tree.
exec {scratch_fd}<"$scratch" || fail 'Cannot reserve the extraction directory.'
scratch_key=$(/usr/bin/stat -Lc '%d:%i:%u:%a' -- "/proc/$$/fd/$scratch_fd")
[[ $scratch_key == *":$UID:700" ]] || fail 'Extraction directory ownership differs.'
unset APPDIR APPIMAGE NO_CLEANUP ELECTRON_RUN_AS_NODE ELECTRON_NO_SANDBOX NODE_OPTIONS NODE_PATH LD_PRELOAD LD_LIBRARY_PATH
export TMPDIR="$scratch" APPIMAGE_EXTRACT_AND_RUN=1 DIAGNOSTIC_HUB_MANAGED_APPIMAGE_SCRATCH="$scratch"
"$image" --appimage-extract-and-run

# Only on a clean return from the outer runtime. Never follow links, traverse a
# mount or accept a different temporary directory. Preserve unknown state on error.
[[ $scratch =~ ^/tmp/dh-ai\.[a-zA-Z0-9]{8}$ && -d $scratch && ! -L $scratch &&
   $(/usr/bin/stat -c '%d:%i:%u:%a' -- "$scratch") == "$scratch_key" ]] ||
    fail 'Extraction directory changed. Cleanup refused.'
/usr/bin/find -P "$scratch" -xdev -depth -delete ||
    fail 'Could not retire the private extraction directory.'
trap - EXIT
[[ ! -e $scratch && ! -L $scratch ]] || fail 'The private extraction directory remains.'
