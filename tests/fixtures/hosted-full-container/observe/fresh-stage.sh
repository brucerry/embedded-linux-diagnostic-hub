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
stage=decode-produced-not-reference
timeout 45 /opt/hub-unsquashfs -processors 2 -no-progress -o 944632 -d "$work/stage" "$input" >"$work/decode.txt"
stage=validate-and-set-stage-metadata
python3 -IB /case/observe/stage.py "$work/stage" apply
stage=build-separate-diagnostic
fresh="$work/fresh-diagnostic.bin"
test ! -e "$fresh"
cd "$work/stage"
env -u SOURCE_DATE_EPOCH timeout 90 "$tool/mksquashfs" "$PWD" "$fresh" -offset 944632 -all-root -noappend -no-progress -quiet -no-xattrs -no-fragments -comp zstd -mkfs-time 1797378946 -processors 2
test "$(stat -c %s "$fresh")" = 123202040
stage=compressed-squashfs-observation
compressed="$(dd if="$fresh" iflag=skip_bytes,count_bytes skip=944632 count=122257408 bs=1M status=none | sha256sum | cut -d' ' -f1)"
printf 'fresh-section squashfs bytes=122257408 sha256=%s\n' "$compressed"
stage=assemble-and-check
dd if="$runtime" of="$fresh" conv=notrunc status=none
stage=append-tool-observation
block_impl="$(dirname "$block")/blockmap/blockmap.js"
printf '%s  %s\n' 3681fc85bae69106c98d39c299242311a3e4f33b4b1a7786d1c0033fb4b1c0e5 "$block_impl" | sha256sum -c --status -
/opt/node/bin/node -p '"fresh-section zlib=" + process.versions.zlib'
stage=append-blockmap
timeout 35 /opt/node/bin/node - "$block" "$fresh" <<'NODE'
const [, , library, file] = process.argv;
require(library).appendBlockmap(file).catch(() => {process.exitCode=1;});
NODE
chmod 0600 "$fresh"
test "$(sha256sum "$input"|cut -d' ' -f1)" = "$before"
stage=final-section-observation
final_size="$(stat -c %s "$fresh")"
test "$final_size" -ge 123202040 && test "$final_size" -lt 130000000
head_sha="$(head -c 944632 "$fresh"|sha256sum|cut -d' ' -f1)"
intermediate="$(head -c 123202040 "$fresh"|sha256sum|cut -d' ' -f1)"
trailer="$(tail -c +123202041 "$fresh"|sha256sum|cut -d' ' -f1)"
printf 'fresh-section runtime sha256=%s\n' "$head_sha"
printf 'fresh-section runtime+squashfs sha256=%s\n' "$intermediate"
printf 'fresh-section blockmap bytes=%s sha256=%s\n' "$((final_size-123202040))" "$trailer"
stage=full-sha-size
test "$final_size" = 123332184
stage=full-sha-exact
printf '%s  %s\n' 09f12f192315de93b99a63b23b25bea1240866644f1f5d6dedd5658cfd274732 "$fresh" | sha256sum -c --status -
test ! -e /case/scratch/fresh-probe.bin
install -m 0400 "$fresh" /case/scratch/fresh-probe.bin
printf '%s  %s\n' 09f12f192315de93b99a63b23b25bea1240866644f1f5d6dedd5658cfd274732 /case/scratch/fresh-probe.bin | sha256sum -c --status -
echo '::notice title=Fresh source-derived AppImage proof::exact-full-sha256-in-private-staging'
# Observation only. Never overwrite the stock image or change its checksum verdict.
stage=normalized-source-derived-image
alternate="$work/private-normalized.bin"
test ! -e "$alternate"
env -u SOURCE_DATE_EPOCH timeout 90 "$tool/mksquashfs" "$PWD" "$alternate" -offset 944632 -all-root -noappend -no-progress -quiet -no-xattrs -no-fragments -comp zstd -mkfs-time 1797378946 -all-time 1797378940 -processors 2
dd if="$runtime" of="$alternate" conv=notrunc status=none
n="$(stat -c %s "$alternate")"
test "$n" -ge 944633 && test "$n" -lt 130000000
sq="$(tail -c +944633 "$alternate" | sha256sum | cut -d' ' -f1)"
printf 'normalized-section runtime+squashfs bytes=%s squashfs-sha=%s\n' "$n" "$sq"
stage=normalized-filesystem-checksum
test "$sq" = 8d0622b300d1ff0094af2d647dddc98844918f916581e0811d3c017c58a33a23
stage=normalized-update-map
timeout 35 /opt/node/bin/node - "$block" "$alternate" <<'NODE'
const [, , library, file] = process.argv;
require(library).appendBlockmap(file).catch(() => {process.exitCode=1;});
NODE
stage=normalized-final-checksum
printf 'normalized-section complete bytes=%s sha=%s\n' "$(stat -c %s "$alternate")" "$(sha256sum "$alternate" | cut -d' ' -f1)"
chmod 0400 "$alternate"
test ! -x "$alternate"
printf '%s  %s\n' 4fdab902beb218565037d14a01cbc4e2768721d09eb974f2efcd4b9bf828cfd2 "$alternate" | sha256sum -c --status -
printf '%s  %s\n' 09f12f192315de93b99a63b23b25bea1240866644f1f5d6dedd5658cfd274732 /case/scratch/fresh-probe.bin | sha256sum -c --status -
test "$(sha256sum "$input"|cut -d' ' -f1)" = "$before"
echo '::notice title=Independent hosted normalized AppImage::fresh source-derived bytes match local experimental checksum; no release credit'
printf '%s\n' 4fdab902beb218565037d14a01cbc4e2768721d09eb974f2efcd4b9bf828cfd2 > /case/scratch/private-normalized-receipt
