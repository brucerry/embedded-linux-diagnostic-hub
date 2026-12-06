#!/usr/bin/env bash
set -euo pipefail
umask 077
source_dir=$(pwd -P)
source_sha=$(git rev-parse HEAD)
sdk=$(dirname "$(dirname "$(realpath "$(command -v node)")")")
test "$(node -v)" = v24.22.2
stage=$(mktemp -d "$HOME/.hub-hosted-input.XXXXXXXX")
mkdir "$stage/sdk"
cp -a -- "$sdk/bin" "$sdk/include" "$sdk/lib" "$stage/sdk/"
chmod -R go-w "$stage/sdk"
git clone -q --no-local --no-checkout "$source_dir" "$stage/source"
git -C "$stage/source" checkout -q --detach "$source_sha"
test "$(git -C "$stage/source" rev-parse HEAD)" = "$source_sha"
test -z "$(git -C "$stage/source" status --porcelain)"
native_check="$stage/source/scripts/lib/linux-native-build-ancestors.mjs"
"$stage/sdk/bin/node" --input-type=module - "$native_check" "$stage" <<'NODE'
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {linuxNativeBuildAncestorCategory: check} = await import(pathToFileURL(process.argv[2]));
const stage = process.argv[3];
for (const dir of [stage, stage + '/source', stage + '/sdk/include/node']) {
    assert.equal(check(dir, process.getuid()), 'accepted');
}
for (const name of ['node_api.h', 'node_api_types.h', 'js_native_api.h', 'js_native_api_types.h']) {
    const s = fs.lstatSync(stage + '/sdk/include/node/' + name);
    assert.ok(s.isFile() && s.uid === process.getuid() && s.nlink === 1 && (s.mode & 0o7022) === 0);
}
NODE
test "$("$stage/sdk/bin/node" -v)" = v24.22.2
test "$(sha256sum "$sdk/bin/node" | cut -d' ' -f1)" = "$(sha256sum "$stage/sdk/bin/node" | cut -d' ' -f1)"
printf '%s\n' "$stage/sdk/bin" >> "${GITHUB_PATH:?}"
printf 'HUB_CAPTURE_SOURCE=%s\n' "$stage/source" >> "${GITHUB_ENV:?}"
printf '%s\n' 'Exact source and original Node bytes staged in owner-controlled directories.'
