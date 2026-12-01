#!/bin/bash
# Test-only, exact pair producer. Nothing here tags, uploads or publishes.
set -euo pipefail
umask 077
test "$#" -eq 7
repo=$1; portal=$2; deps=$3; node=$4; runtime=$5; out=$6; workflow=$7
test -d "$out" && test -z "$(find "$out" -mindepth 1 -print -quit)"
verify() { printf '%s  %s\n' "$1" "$2" | sha256sum -c - >/dev/null; }
verify 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 "$node"
verify a2ec544005ca424d2262b1379e39abef4c21d310b8190aadbbcae8ea9c28f57e "$runtime"
verify 403080bcd98ea7be2cbb261a10e99a89571e3a3beed6ab6cc3b88e01a0b51053 /usr/bin/mksquashfs
verify 1a1700bfb33f1c3145ae9886dea80d66ec3adc6fc6c8c9562242f5133339d63d "$portal/resources/app.asar"
verify d022375d1b59ea9af3a23b9b8f54d03b23281a592e99a28b520d28337d1cd85a "$workflow/public/app-icon.png"
cp -a "$portal" "$out/current.AppDir"
cat > "$out/current.AppDir/diagnostic-hub.desktop" <<'DESKTOP'
[Desktop Entry]
Name=Diagnostic Hub
Comment=Diagnostic workbench for embedded Linux
Type=Application
Exec=diagnostic-hub %U
Icon=diagnostic-hub
Categories=Development;
Terminal=false
StartupWMClass=diagnostic-hub-native
DESKTOP
cp "$workflow/public/app-icon.png" "$out/current.AppDir/diagnostic-hub.png"
cp "$workflow/public/app-icon.png" "$out/current.AppDir/.DirIcon"
chmod 0600 "$out/current.AppDir/"{diagnostic-hub.desktop,diagnostic-hub.png,.DirIcon}
cp -a "$out/current.AppDir" "$out/future.AppDir"
future=3f91802b70cc3a0651da6ac90c83aea29ed63612
test "$(git -C "$repo" rev-parse "$future^")" = 87169ec9ec7f904f84c62136fd0417f2c526902b
git -C "$repo" archive --format=tar "$future" > "$out/future-source.tar"
verify 3b845199a0fd2c9b9b3ecb0bdd5e8ac0e18f2111356a244dae4a9902defdccd2 "$out/future-source.tar"
d="$out/src"; mkdir "$d"
tar --no-same-permissions -xf "$out/future-source.tar" -C "$d"
cp -a --reflink=auto "$deps" "$d/node_modules"
mkdir -p "$d/node_modules/.vite-temp"
S=(/usr/bin/bwrap --unshare-net --unshare-pid --die-with-parent --clearenv --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --bind "$out" "$out" --ro-bind "$d/node_modules" "$d/node_modules" --tmpfs "$d/node_modules/.vite-temp" --chdir "$d" --setenv PATH /usr/bin:/bin --setenv LANG C.UTF-8 --setenv TZ UTC --setenv HOME "$d" --setenv CI true --setenv NPM_CONFIG_OFFLINE true --setenv NPM_CONFIG_IGNORE_SCRIPTS true)
"${S[@]}" "$node" scripts/ci/linux-tracked-desktop-preview/compile.mjs > "$out/desktop.out"
"${S[@]}" "$node" node_modules/vite/bin/vite.js build > "$out/renderer.out" 2>&1
cp -a "$d/bundles/linux-desktop" "$d/dist-electron"
for f in linux-setup-{bootstrap,install,review}.cjs; do cmp "$d/dist-electron/$f" "$out/future.AppDir/resources/$f"; done
"${S[@]}" "$node" "$workflow/scripts/ci/linux-appimage-runtime/pack-future.cjs" "$out" "$portal/resources/app.asar"
for lane in current future; do
 "${S[@]}" /usr/bin/mksquashfs "$out/$lane.AppDir" "$out/$lane.squashfs" -noappend -all-root -no-xattrs -no-progress -processors 1 -mkfs-time 0 -all-time 0 > "$out/$lane.squash.log"
 cat "$runtime" "$out/$lane.squashfs" > "$out/$lane.AppImage"
done
verify c5d6de49768693b91a312eb697a3ef7ea359af746c59dfd7c3810d0d55f6fdb1 "$out/current.AppImage"
verify 1f7a0f84e960a4ea9797cd4941b261acd60e7c289129b1ea95c04a96b29cdec8 "$out/future.AppImage"
