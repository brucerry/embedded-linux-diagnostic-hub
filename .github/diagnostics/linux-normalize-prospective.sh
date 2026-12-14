#!/usr/bin/env bash
set -euo pipefail
test "$#" = 3
source="$1"
out="$2"
mksquashfs="$3"
test -d "$source/release"
test -d "$out" && test ! -L "$out" && test -z "$(ls -A "$out")"
test -x "$mksquashfs"
umask 022
export LC_ALL=C TZ=UTC SOURCE_DATE_EPOCH=1797245867
app="$source/release/Diagnostic-Hub-linux-x64.AppImage"
archive="$source/release/Diagnostic-Hub-linux-x64.tar.gz"
image="$out/Diagnostic-Hub-linux-x64.AppImage"
offset="$("$app" --appimage-offset)"
test "$offset" = 944632
unsquashfs -q -no-progress -processors 2 -o "$offset" -d "$out/appdir" "$app"
find -P "$out/appdir" -exec touch -h -d "@$SOURCE_DATE_EPOCH" -- {} +
"$mksquashfs" "$out/appdir" "$image" -offset "$offset" -all-root -noappend -no-progress -quiet -no-xattrs -no-fragments -processors 2
head -c "$offset" "$app" | dd of="$image" bs=65536 conv=notrunc status=none
chmod 755 "$image"
node -e 'require(process.argv[1]).appendBlockmap(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1})'     "$source/node_modules/app-builder-lib/out/targets/differentialUpdateInfoBuilder.js" "$image"
mkdir -m 700 "$out/tar-root"
tar --no-same-owner --same-permissions -xzf "$archive" -C "$out/tar-root"
tar --sort=name --format=ustar --blocking-factor=1 --mtime="@$SOURCE_DATE_EPOCH" --owner=0 --group=0 --numeric-owner     -C "$out/tar-root" -cf - Diagnostic-Hub-linux-x64 | gzip -n > "$out/Diagnostic-Hub-linux-x64.tar.gz"
