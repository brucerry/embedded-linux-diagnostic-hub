#!/bin/bash
set -euo pipefail
umask 077
[[ $# == 4 ]]
lane=$(cd -- "$(dirname -- "$0")" && pwd -P)
stock=$(realpath -e -- "$1"); source=$(realpath -e -- "$2"); stock_out=$(realpath -e -- "$3"); runtime=$(realpath -e -- "$4")
[[ $stock == "$1" && $source == "$2" && $stock_out == "$3" && $runtime == "$4" && $stock != "$source" ]]
readonly frozen=d883ccc7af6c95bd2510eda1b1bbe9ab91bee330
for x in "$stock" "$source"; do [[ $(git -C "$x" rev-parse HEAD) == "$frozen" ]]; done
scratch=$(mktemp -d "$HOME/.hub-v060-fuse-repack.XXXXXXXX")
HUB_REVIEW_STAGE_RECORD="$scratch/stage.txt" bash "$lane/../v060-desktop-transport-review/rehearse.sh" "$source"
stage=$(cat "$scratch/stage.txt")
[[ $stage == "$HOME"/.hub-v060-transport-review.* && $stage == "$(realpath -e -- "$stage")" ]]
archive="$stock_out/readback/resources/app.asar"
printf '%s  %s\n' b168e09a808436097ab8738579621763f5e0b929addf07d7a60a6e6540fe9ade "$archive" | sha256sum -c -
mkdir -m 700 "$scratch/overlay" "$scratch/overlay/node_modules" "$scratch/out"
ln -s "$stage/desktop/ssh2" "$scratch/overlay/node_modules/ssh2"
node "$lane/repack.cjs" "$stock/node_modules/@electron/asar" "$archive" "$scratch/app.asar" "$scratch/asar-tree" \
    "$stage/dist/main.cjs" "$stock/dist-electron/main.cjs" "$scratch/asar-receipt.json" "$scratch/overlay" "$stage/dist/preload.cjs"
node "$lane/interruption/ssh-provenance.cjs" "$stock" "$scratch/app.asar"
python3 -IB "$lane/compose-review.py" "$stock_out/Diagnostic-Hub-linux-x64.AppImage" "$runtime" "$scratch/app.asar" "$scratch/out"
if [[ ${GITHUB_ENV:-} ]]; then
    printf 'HUB_REVIEW_IMAGE_DIR=%s\n' "$scratch/out" >> "$GITHUB_ENV"
fi
