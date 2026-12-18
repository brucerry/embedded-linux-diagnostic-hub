#!/bin/bash
set -euo pipefail
export LC_ALL=C TZ=UTC
umask 077
stage=admission
trap 'printf "::error title=Fresh stage proof phase::%s\n" "$stage"' ERR
test "$(id -u)" = 10001
test "$(stat -c %a /case/scratch)" = 700
shopt -s nullglob
a=(/case/product/release/*.AppImage)
test "${#a[@]}" = 1
input="${a[0]}"
test -f "$input" && test ! -L "$input"
test "$(stat -c %s "$input")" -lt 130000000
before="$(sha256sum "$input" | cut -d' ' -f1)"
work="$(mktemp -d /case/scratch/fresh-stage.XXXXXXXX)"
stage=tool-cache-directory
tools=( "$ELECTRON_BUILDER_CACHE"/appimage@1.0.3/appimage-tools-runtime-20251108-*/ )
test "${#tools[@]}" = 1
tool="${tools[0]%/}"
test -d "$tool" && test ! -L "$tool"
stage=tool-wrapper-link
test "$(readlink "$tool/mksquashfs")" = appimage-tool
stage=tool-archives-and-checksums
runtime="$tool/runtimes/runtime-x64"
block=/case/product/node_modules/app-builder-lib/out/targets/differentialUpdateInfoBuilder.js
printf '%s  %s\n' \
 b4a6ca0d0cde9a665ed6e9adac266dc00c3449b3885a4718a0bcb530ed6d0be8 "$tool/appimage-tool" \
 4dd903764f04d65559508e67a98e91b054af2962181e3bc6a2b0449b1b07bf80 "$tool/select-runtime.env" \
 dac172a43e46b9d3f96a8ef270d1fe8194e46ace2863f72a03a24eb0f8f9e61c "$tool/linux/x64/mksquashfs" \
 70ccbc667e32cf4fb66bb7183c32ced9e0df4eec6a9093aae7d2471b7c053b64 "$tool/linux/x64/lib/libzstd.so.1" \
 2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d "$runtime" \
 d9ae97504feb6a3bcf2232fb1fa3e2d206f9c7d319f2ae1e1f5d2a27e3c5471d "$block" | sha256sum -c --status -
test "$(stat -c %s "$runtime")" = 944632
stage=normalized-appimage
epoch=1797378946
# Keep the outer scratch directory private. Only preserve normal artifact modes while decoding its contents.
test "$(stat -c %a "$work")" = 700
(umask 022; timeout 60 /opt/hub-unsquashfs -processors 2 -no-progress -o 944632 -d "$work/stage" "$input") >"$work/decode.txt"
test "$(stat -c %a "$work")" = 700
asar=cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b
printf '%s  %s\n' "$asar" "$work/stage/resources/app.asar" | sha256sum -c --status -
env -u SOURCE_DATE_EPOCH LD_LIBRARY_PATH="$tool/linux/x64/lib" timeout 100 "$tool/linux/x64/mksquashfs" "$work/stage" "$work/inner.sq" -all-root -noappend -no-progress -quiet -no-xattrs -no-fragments -comp zstd -mkfs-time "$epoch" -all-time "$epoch" -processors 2
image="$work/Diagnostic-Hub-linux-x64.AppImage"
cat "$runtime" "$work/inner.sq" > "$image"
printf '%s  %s\n' 3681fc85bae69106c98d39c299242311a3e4f33b4b1a7786d1c0033fb4b1c0e5 "$(dirname "$block")/blockmap/blockmap.js" | sha256sum -c --status -
test "$(/opt/node/bin/node -p 'process.versions.zlib')" = 1.3.2.1-motley-8002e91
timeout 40 /opt/node/bin/node -e 'require(process.argv[1]).appendBlockmap(process.argv[2]).catch(()=>{process.exitCode=1})' "$block" "$image"
stage=report-appimage-sections
printf '%s  %s
' 43d1308d643739ad25e9c47a52a78e80c1f7c1d6528b48c0ac6fedd3632d5ef7 /case/observe/normalized-local-reference.json | sha256sum -c --status -
python3 -IB /case/observe/normalized-custody.py "$work/stage" "$image" "$work/inner.sq" >"$work/manifest.json"
python3 -IB - "$work/manifest.json" <<'PYSECTIONS'
import json,sys
a=json.load(open('/case/observe/normalized-local-reference.json'))
b=json.load(open(sys.argv[1]))
for k in ('runtime','squashfs','blockmap','image'):
 print('normalized-section',k,'local='+a[k],'hosted='+b[k],'match='+str(a[k]==b[k]))
x={e['path']:e for e in a['entries']}; y={e['path']:e for e in b['entries']}
missing=set(x)-set(y); extra=set(y)-set(x)
diff=[k for k in sorted(set(x)&set(y)) if x[k]!=y[k]]
print('normalized-entries',len(x),len(y),'missing',len(missing),'extra',len(extra),'different',len(diff))
for k in diff[:24]:
 print('normalized-entry-diff',repr(k),sorted(f for f in set(x[k])|set(y[k]) if x[k].get(f)!=y[k].get(f)))
if a != b: raise SystemExit('Normalized AppImage staged entries or sections differ')
PYSECTIONS
stage=normalized-tar
archiver=( "$ELECTRON_BUILDER_CACHE"/7zip@1.0.0/7zip-linux-x64-*/bin/7zz )
test "${#archiver[@]}" = 1
printf '%s  %s\n' 9a556170350dafb60a97348b86a94b087d97fd36007760691576cac0d88b132b "${archiver[0]}" | sha256sum -c --status -
prod=/case/product
test "$(/opt/node/bin/node -p "require('$prod/node_modules/tar/package.json').version")" = 7.5.22
cd "$work"
timeout 60 /opt/node/bin/node -e 'require(process.argv[1]).create({file:"payload.tar",portable:true,cwd:process.argv[2],prefix:"Diagnostic-Hub-linux-x64",mtime:new Date(+process.argv[3]*1000)},["."]).catch(()=>{process.exitCode=1})' "$prod/node_modules/tar" "$prod/release/linux-unpacked" "$epoch"
touch -d "@$epoch" payload.tar
timeout 240 "${archiver[0]}" a -tgzip -mx=9 -bd -bb0 Diagnostic-Hub-linux-x64.tar.gz payload.tar >gzip.log
gzip -t Diagnostic-Hub-linux-x64.tar.gz
test "$(gzip -dc Diagnostic-Hub-linux-x64.tar.gz | sha256sum | cut -d' ' -f1)" = "$(sha256sum payload.tar | cut -d' ' -f1)"
test "$(sha256sum "$input" | cut -d' ' -f1)" = "$before"
stage=report-and-pin
sha256sum Diagnostic-Hub-linux-x64.AppImage payload.tar Diagnostic-Hub-linux-x64.tar.gz
printf '%s  %s\n' 3e14dbec81f7637f252aacde4008c0d7c7304cd36117b8bfe2f9bf83c9a0999f Diagnostic-Hub-linux-x64.AppImage d62a6703ab97ff95a7532e66196469c42853161018656808106234379d13ef31 payload.tar f5d77be88247a9f0bf29d48f789ff6227f345167d7170e29c31446a320391478 Diagnostic-Hub-linux-x64.tar.gz | sha256sum -c -
install -m 0400 "$image" /case/scratch/normalized.AppImage
install -m 0400 Diagnostic-Hub-linux-x64.tar.gz /case/scratch/normalized.tar.gz
