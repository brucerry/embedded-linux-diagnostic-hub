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
pin effcd67d342ae7acb81595e8aa7abb5f386248b87bc1ae1e4defc5bc06d56155 "$source_tar"
pin 3f198e63cbd2ed12bce65b5c1f53bca99fd7aa31bcd18b76491b5d2290fc04ad "$entries/verification-file-names.json"
pin 23756a9796aa1406a92bc696afb9049812a96ffb81783e6e643a4fded1c730f0 "$fresh/dist-linux-native/build-info.json"
pin d20a3d575231308355594659d08e85c450a8405189238196cdaf8cb5b27055fb "$inventory"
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
expect=55c5d7ec2e5e9600a7eaed64cc11910fdc5bdf86bcfb40afdc91a7c56430da0f
pin "$expect" "$out/Diagnostic-Hub-linux-x64.tar.gz"
"$node" "$workflow/scripts/ci/linux-installer-native-lifecycle/verify-portable-tar.mjs" "$workflow" "$out/Diagnostic-Hub-linux-x64.tar.gz" "$expect" "$inventory"
