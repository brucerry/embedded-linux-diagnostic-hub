#!/bin/bash
set -euo pipefail
umask 077
test "$#" = 3
archive=$1
project=$2
root=$3
test -d "$root" && test ! -L "$root"
test -f "$archive" && test ! -L "$archive"
printf '%s  %s\n' f5d77be88247a9f0bf29d48f789ff6227f345167d7170e29c31446a320391478 "$archive" | sha256sum -c --status -
LC_ALL=C tar -tvzf "$archive" | awk 'substr($0,1,1)!="-" && substr($0,1,1)!="d"{bad++} END {exit bad!=0}'
LC_ALL=C tar -tzf "$archive" | awk '/^\// || /(^|\/)\.\.(\/|$)/ || /\\/{bad++} END {exit bad!=0}'
mkdir "$root/intake" "$root/out" "$root/profile" "$root/home" "$root/tmp" "$root/config" "$root/cache" "$root/data" "$root/runtime"
tar --no-same-owner --no-same-permissions -xzf "$archive" -C "$root/intake"
test "$(find "$root/intake" -mindepth 1 -maxdepth 1 | wc -l)" = 1
test -x "$root/intake/Diagnostic-Hub-linux-x64/AppRun"
mv -T "$root/intake/Diagnostic-Hub-linux-x64" "$root/out/linux-unpacked"
printf '%s  %s\n' cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b "$root/out/linux-unpacked/resources/app.asar" | sha256sum -c --status -
python3 - "$project" "$root" <<'PY'
import json,os,sys
p,r=map(os.path.realpath,sys.argv[1:])
print(json.dumps(dict(source='1eacd58f9ac005b3ea4e6979acaca70b5dba3cda',project=p,root=r,profile=r+'/profile',appdir=r+'/out/linux-unpacked',asarSHA256='cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b')))
PY
