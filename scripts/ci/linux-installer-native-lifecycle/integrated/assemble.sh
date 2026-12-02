#!/bin/bash
# Offline build-only assembly. Inputs must come from separately pinned builders.
set -euo pipefail
umask 077
test "$#" -eq 9
node=$1; source_tar=$2; base=$3; entries=$4; fresh=$5; closure=$6; inventory=$7; out=$8; workflow=$9
here=$(cd -- "${BASH_SOURCE[0]%/*}" && pwd -P)
test -d "$out" && test -z "$(find "$out" -mindepth 1 -print -quit)"
pin() { printf '%s  %s\n' "$1" "$2" | sha256sum -c - >/dev/null; }
pin 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 "$node"
pin 611b7a6d35237487168e767c68da23e4feb45dd9f51cc6529d383d7e08f1d968 "$source_tar"
pin 9bdb45009e387a67234a9d47cbb25074f159e754ad80c3c9fe57234c2ea2b183 "$entries/verification-file-names.json"
pin 23756a9796aa1406a92bc696afb9049812a96ffb81783e6e643a4fded1c730f0 "$fresh/dist-linux-native/build-info.json"
pin def9f659cea2d3379e2823bb600dbda4a98f7b139291909ab46fa62f26bc7390 "$inventory"
mkdir "$out/desktop" "$out/complete" "$out/complete/source"
tar --no-same-permissions -xf "$source_tar" -C "$out/complete/source"
"$node" "$here/pack.cjs" "$entries/node_modules/@electron/asar" "$base" "$out/desktop" "$entries" "$closure" > "$out/desktop/readback.json"
cp -a "$out/desktop/candidate.AppDir" "$out/complete/Diagnostic-Hub-linux-x64"
cp -a "$entries/bundles/linux-desktop" "$out/complete/source/dist-electron"
cp -a "$fresh/dist-linux-native" "$out/complete/source/dist-linux-native"
chmod go-w "$out/complete/source/dist-electron/"*.cjs "$out/complete/source/scripts/"linux-{launcher,installed-launcher,setup-install}.sh
"$node" "$here/rebuild.cjs" "$entries/node_modules/@electron/asar" "$fresh" "$out/complete" > "$out/integrated-receipt.json"
bundle="$out/complete/Diagnostic-Hub-linux-x64"
chmod 0644 "$bundle/resources/"{app.asar,linux-setup-review.cjs}
chmod 0755 "$bundle/resources/linux-setup-install.sh"
tar --format=ustar --blocking-factor=1 --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -cf - -C "$out/complete" Diagnostic-Hub-linux-x64 | gzip -n -9 > "$out/Diagnostic-Hub-linux-x64.tar.gz"
expect=76fc6884b3aeaa3eca4d9dd457628c1ba5881a316a185be025bd35c35000fe32
pin "$expect" "$out/Diagnostic-Hub-linux-x64.tar.gz"
"$node" "$workflow/scripts/ci/linux-installer-native-lifecycle/verify-portable-tar.mjs" "$workflow" "$out/Diagnostic-Hub-linux-x64.tar.gz" "$expect" "$inventory"
