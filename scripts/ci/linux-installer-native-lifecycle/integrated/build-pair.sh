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
verify 72f3a900fa68c7aa497c33aed7fe0e9b2f2d21909c0032958a86d92a64a5ba47 "$portal/resources/app.asar"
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
future=f05a8021b01bee5eb2b9035d4ca76af18beeca0e
test "$(git -C "$repo" rev-parse "$future^")" = 0f7ccb896f837d9551e374ec358a647166e263b6
git -C "$repo" archive --format=tar "$future" > "$out/future-source.tar"
verify 1b260b1ecc095148f33107575190ba58fd23d4b87c4482e979766dadb7906880 "$out/future-source.tar"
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
verify 18d29178b37d75e8d0121d6f5f002b9243f38a1a7d2a48070c13a0d368fa7c1e "$out/current.AppImage"
verify 58a3bb4e521f93ecae07148dbb19d90fae92eb8ad9bdb74aa463008dcad0dd6a "$out/future.AppImage"
