#!/bin/sh
set -eu
export LANG=C LC_ALL=C TZ=UTC SOURCE_DATE_EPOCH=0
apk --no-network --no-cache --arch x86_64 --repositories-file /pins/repositories.arch add --no-scripts bash alpine-sdk file autoconf automake libtool xz eudev-dev gettext-dev linux-headers meson zstd-dev zstd-static zlib-dev zlib-static clang musl-dev mimalloc-dev
apk --no-network --repositories-file /pins/repositories.arch info -v > /work/installed-apks.txt
python3 -B -c 'import sys,json; a=set(open("/work/installed-apks.txt").read().splitlines()); r=json.load(open("/inputs/apk-byte-lock.json")); assert all(x["name"]+"-"+x["version"] in a for x in r["packages"])'
cd /work
bash scripts/common/install-dependencies.sh
bash scripts/build-runtime.sh
