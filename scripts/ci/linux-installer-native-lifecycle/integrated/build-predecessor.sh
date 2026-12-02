#!/bin/bash
# Rebuild the pinned test-only predecessor from its immutable source.
set -euo pipefail
umask 077
test "$#" -eq 4
repo=$1; base=$2; node=$3; out=$4
here=$(cd -- "${BASH_SOURCE[0]%/*}/.." && pwd -P)
builders="$here/../linux-installer-rebuild"
test "$(dirname "$base")" = "$(dirname "$out")"
test -d "$out" && test -z "$(find "$out" -mindepth 1 -print -quit)"
pin() { printf '%s  %s\n' "$1" "$2" | sha256sum -c - >/dev/null; }
commit=f30d8780919ea777fd72952b3e4442bb896e39d2
test "$(git -C "$repo" rev-parse "$commit^{tree}")" = 801fd7156dba1d9a058cabd5d294ef218c7faaf3
pin 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 "$node"
pin 345c0311f88423dacc1c88ad0880e0b4f83d54a8dc8d9927dbd2e1808df812be "$base/Diagnostic-Hub-linux-x64/resources/app.asar"
git -C "$repo" archive --format=tar "$commit" > "$out/source.tar"
pin 6a8f92086cd5dc0cee42a955dfc4dc0b88604226256f5de24193d15c1f086a92 "$out/source.tar"
mkdir "$out/src"; tar --no-same-permissions -xf "$out/source.tar" -C "$out/src"
python3 -IB - "$builders" "$out/src" <<'PY'
from pathlib import Path
import hashlib, json, sys
builder, target = map(Path, sys.argv[1:])
pins = json.loads((builder/'pins.json').read_bytes())['sourceProjections']
assert len(pins) == 8
for name, sha in pins.items():
    raw = (builder/'projection'/name).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == sha
    if name in ('package.json', 'package-lock.json'):
        assert raw.count(b'"version": "0.6.0"') == (1 if name == 'package.json' else 2)
        raw = raw.replace(b'"version": "0.6.0"', b'"version": "0.6.0-qualification.0"')
    (target/name).write_bytes(raw)
PY
cp -a --reflink=auto "$base/src/node_modules" "$out/src/node_modules"
mkdir -p "$out/src/node_modules/.vite-temp"
/usr/bin/bwrap --unshare-net --unshare-pid --die-with-parent --clearenv \
    --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --bind "$out" "$out" \
    --ro-bind "$out/src/node_modules" "$out/src/node_modules" --tmpfs "$out/src/node_modules/.vite-temp" \
    --chdir "$out/src" --setenv HOME "$HOME" --setenv PATH /usr/bin:/bin --setenv LANG C.UTF-8 \
    --setenv TZ UTC --setenv CI true --setenv NODE_DISABLE_COMPILE_CACHE 1 \
    --setenv NPM_CONFIG_OFFLINE true --setenv NPM_CONFIG_IGNORE_SCRIPTS true \
    --setenv PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD 1 /bin/bash -eu -c '
        "$1" node_modules/vite/bin/vite.js build > "$4/frontend.log" 2>&1
        "$1" scripts/build-desktop-rolldown.mjs > "$4/desktop.log" 2>&1
        "$1" "$2/qualification-a.cjs" assemble "$3" "$4"
        "$1" "$5/tar.cjs" "$4"
        "$1" "$2/qualification-a.cjs" verify "$3" "$4"
    ' _ "$node" "$here" "$base" "$out" "$builders"
# The preparer checks real ownership, mode and inode identities against the
# ordinary runner, as in the B preparer. Keep that verification outside the
# compiler's user namespace while using only its pinned finished outputs.
/usr/bin/env -i HOME="$HOME" PATH=/usr/bin:/bin LANG=C.UTF-8 TZ=UTC \
    "$node" "$here/prepare-a.mjs" "$out" "$out/src"
