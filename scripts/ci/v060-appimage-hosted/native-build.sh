#!/bin/bash
# Run the unchanged exact native compiler using only a verified private Node/header copy.
set -euo pipefail
umask 077
[[ $# == 2 ]]
root=$(realpath "$1"); stage=$(realpath "$2")
[[ $root == "$1" && $stage == "$2" && $stage == "$HOME"/.folder-firstboot-hosted.* ]]
test "$(git -C "$root" rev-parse HEAD)" = d883ccc7af6c95bd2510eda1b1bbe9ab91bee330
test "$(git -C "$root" rev-parse HEAD^{tree})" = fc1592b29dec9cabf4513d0c0d004cd49d88969d
test ! -e "$root/dist-linux-native" && test ! -L "$root/dist-linux-native"
source_node=$(realpath "$(command -v node)")
test "$(node --version)" = v24.22.2
(cd "$root"; node --input-type=module <<'NODE'
import path from 'node:path';
import {linuxNativeBuildAncestorCategory as category} from './scripts/lib/linux-native-build-ancestors.mjs';
const uid=process.getuid();
function probe(target) {try {return category(target,uid)} catch (err) {return err?.code==='ENOENT'?'missing':'unobserved';}}
console.log(JSON.stringify({toolcacheHeaders:probe(path.resolve(path.dirname(process.execPath),'../include/node')),
  checkoutParent:probe(process.cwd())}));
NODE
)
sdk="$stage/private-sdk"
target="$stage/native-src"
mkdir -m 0700 "$sdk" "$target"
mkdir -p "$sdk/bin" "$sdk/include/node"
copy_verified() {
  local f=$1 dest=$2 hex=$3 mode=$4
  test -f "$f" && test ! -L "$f"
  printf '%s  %s\n' "$hex" "$f" | sha256sum -c --status
  install -m "$mode" -- "$f" "$dest"
  printf '%s  %s\n' "$hex" "$dest" | sha256sum -c --status
}
copy_verified "$source_node" "$sdk/bin/node" 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 0700
hdr=$(dirname "$source_node")/../include/node
copy_verified "$hdr/node_api.h" "$sdk/include/node/node_api.h" 2d4560831e525b47b060ec8a0864ab73993df9e20215ce9f0fe7b24cd31af32a 0600
copy_verified "$hdr/node_api_types.h" "$sdk/include/node/node_api_types.h" a25356630d3058f0a0c8937d9f297e9471e037fda58c2696d8a505c2bd99cb00 0600
copy_verified "$hdr/js_native_api.h" "$sdk/include/node/js_native_api.h" 82d3708ce120f8000ec34d72e1aa70b0d7d8a43027986293681374a71b2cb840 0600
copy_verified "$hdr/js_native_api_types.h" "$sdk/include/node/js_native_api_types.h" 4f19cb90d240765cc0961d92a1ee20f65fdc50db7de1ab0a5cb6bc227224e1a0 0600
git -C "$root" archive HEAD scripts/build-linux-native.mjs scripts/lib/linux-native-build-ancestors.mjs native/linux-rename-noreplace | tar --no-same-owner --no-same-permissions -x -C "$target"
expected_output="$target/dist-linux-native"
(cd "$target"; "$sdk/bin/node" --input-type=module - "$expected_output" <<'NODE'
import {buildLinuxNative} from './scripts/build-linux-native.mjs';
try {const result=await buildLinuxNative(process.argv[2]); console.log(JSON.stringify(result));}
catch(err) {const code=err?.message; console.error(typeof code==='string'&&/^LINUX_NATIVE_BUILD_[A-Z_]+$/.test(code)?code:'Linux native build refused; no qualified output.');process.exitCode=1;}
NODE
)
test -f "$expected_output/build-info.json"
test -f "$expected_output/diagnostic_hub_rename_noreplace.node"
cp -a -- "$expected_output" "$root/dist-linux-native"
