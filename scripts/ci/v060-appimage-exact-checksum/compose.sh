#!/bin/bash
set -euo pipefail
umask 077
test "$#" -eq 2
out=$(realpath -e "$1")
runtime=$(realpath -e "$2")
test "$(git rev-parse HEAD HEAD^{tree})" = $'d883ccc7af6c95bd2510eda1b1bbe9ab91bee330\nfc1592b29dec9cabf4513d0c0d004cd49d88969d'
git diff --exit-code HEAD
printf '%s  %s\n' a2ec544005ca424d2262b1379e39abef4c21d310b8190aadbbcae8ea9c28f57e "$runtime" | sha256sum -c -
archive=release/Diagnostic-Hub-linux-x64.tar.gz
test -f "$archive" && test ! -L "$archive"
python3 -IB - "$archive" <<'PY'
import sys,tarfile
with tarfile.open(sys.argv[1], 'r:gz') as t:
    seen=set()
    for m in t:
        p=m.name.rstrip('/').split('/')
        assert p[0]=='Diagnostic-Hub-linux-x64' and all(x not in ('','.','..') for x in p)
        assert m.name not in seen and (m.isfile() or m.isdir()) and not (m.mode & 0o7000)
        seen.add(m.name)
    assert len(seen)<150
PY
tar --no-same-owner -xzf "$archive" -C "$out"
app="$out/Diagnostic-Hub-linux-x64"
node -e 'const a=require("@electron/asar"); if(JSON.parse(a.extractFile(process.argv[1],"package.json")).version!=="0.6.0")process.exit(1); a.extractFile(process.argv[1],"dist-electron/main.cjs")' "$app/resources/app.asar"
printf '%s\n' '[Desktop Entry]' 'Name=Diagnostic Hub' 'Comment=Diagnostic workbench for embedded Linux' 'Type=Application' 'Exec=diagnostic-hub %U' 'Icon=diagnostic-hub' 'Categories=Development;' 'Terminal=false' 'StartupWMClass=diagnostic-hub-native' > "$app/diagnostic-hub.desktop"
desktop-file-validate "$app/diagnostic-hub.desktop"
git show HEAD:public/app-icon.png > "$app/diagnostic-hub.png"
cp "$app/diagnostic-hub.png" "$app/.DirIcon"
chmod 0644 "$app/diagnostic-hub.desktop" "$app/diagnostic-hub.png" "$app/.DirIcon"
python3 -IB "$(dirname "$0")/normalize.py" "$out"
mksquashfs "$app" "$out/payload.squashfs" -noappend -all-root -no-xattrs -no-progress -processors 2 -mkfs-time 0 -all-time 0 > "$out/compose.log"
image="$out/Diagnostic-Hub-linux-x64.AppImage"
cat "$runtime" "$out/payload.squashfs" > "$image"
unsquashfs -o 870904 -processors 2 -d "$out/readback" "$image" > "$out/readback.log"
diff -qr --no-dereference "$app" "$out/readback"
chmod 0500 "$image"
sha256sum "$archive" "$image" "$app/resources/app.asar"
