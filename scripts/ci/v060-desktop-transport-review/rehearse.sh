#!/bin/bash
# Build-only review. No app launch, artifacts upload, tag, or publisher.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
[[ $# == 1 && -d $1 && ! -L $1 ]]
product=$(cd -- "$1" && pwd -P)
[[ $(git -C "$product" rev-parse --show-toplevel) == "$product" ]]
[[ $(git -C "$product" rev-parse HEAD) == d883ccc7af6c95bd2510eda1b1bbe9ab91bee330 ]]
[[ $(git -C "$product" rev-parse 'HEAD^{tree}') == fc1592b29dec9cabf4513d0c0d004cd49d88969d ]]
[[ -z $(git -C "$product" status --porcelain --untracked-files=all) && ! -e "$product/node_modules" && ! -L "$product/node_modules" ]]
[[ $(node --version) == v24.22.2 ]]
check() { printf '%s  %s\n' "$1" "$2" | sha256sum --strict --check -; }
check 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 "$(realpath "$(command -v node)")"
check 8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d "$product/package-lock.json"
(
    cd "$here"
    check 97956684895f2766b59a89a66fccde6513f54876464a5f6d4ab0f6c5167f16ec review-inputs.sha256
    sha256sum --strict --check review-inputs.sha256
)
if [[ ${HUB_REVIEW_STAGE_RECORD:-} ]]; then
    [[ $HUB_REVIEW_STAGE_RECORD == "$HOME"/.hub-v060-fuse-repack.*/stage.txt ]]
    stage_record_parent=$(realpath -e -- "$(dirname -- "$HUB_REVIEW_STAGE_RECORD")")
    [[ $HUB_REVIEW_STAGE_RECORD == "$stage_record_parent"/stage.txt ]]
    [[ ! -e $HUB_REVIEW_STAGE_RECORD && ! -L $HUB_REVIEW_STAGE_RECORD ]]
    [[ $(stat -c '%u:%a' "$stage_record_parent") == "$(id -u):700" ]]
fi
stage=$(mktemp -d "$HOME/.hub-v060-transport-review.XXXXXXXX")
mkdir -m 700 -- "$stage/home" "$stage/npm" "$stage/tmp" "$stage/desktop"
export TMPDIR="$stage/tmp"
touch -- "$stage/user.npmrc" "$stage/global.npmrc"
cd "$product"
HOME="$stage/home" npm_config_cache="$stage/npm" npm_config_userconfig="$stage/user.npmrc" npm_config_globalconfig="$stage/global.npmrc" \
    npm ci --ignore-scripts --no-audit --no-fund --include=dev --include=optional
node scripts/verify-shipping-ssh2.cjs
python3 "$here/stage-desktop-ssh2.py" "$product" "$stage/desktop"
while read -r digest source; do
    [[ $digest =~ ^[a-f0-9]{64}$ ]]
    if [[ $source != overlay/* ]]; then continue; fi
    dest=${source#overlay/}
    [[ -d $(dirname "$dest") && ! -L $dest && ! -L $here/$source ]]
    install -m 0644 -- "$here/$source" "$dest"
done <"$here/review-inputs.sha256"
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/esbuild electron/main.ts electron/preload.ts --bundle --platform=node --format=cjs \
    --outdir="$stage/dist" --out-extension:.js=.cjs --external:electron --external:ssh2 --preserve-symlinks
check 64b90e944ea5793598cb3f5130d09298dbb820f0840d0ddaf200ca4317135acc "$stage/dist/main.cjs"
check 38d029db3e6d2a51cc0f30107d34528d2b9ac7105c6758bbf9d8a1536a784b31 "$stage/dist/preload.cjs"
check edd3484daa9d942bc5a6412edc9cf11f85df40b2db10b07877bbfe694beac7f4 "$product/node_modules/ssh2/lib/client.js"
check 53e92988a025009b192b72be110bd240b5653f88dbdec93e515e3e401e7f94aa "$product/node_modules/ssh2/lib/Channel.js"
check 0292221af6d4320b0fd52f7edcff80b2a5afb588a1133c3aa26f558d5ae4ea85 "$stage/desktop/ssh2/lib/client.js"
check 1495ddb9c17a426c92187b0141d1afe35862f57080a94b063a9a9521497d359b "$stage/desktop/ssh2/lib/Channel.js"
printf '%s\n' 'Review compile only: stock SSH dependency intact, both bundles match, no application execution or release.'
if [[ ${HUB_REVIEW_STAGE_RECORD:-} ]]; then
    [[ $HUB_REVIEW_STAGE_RECORD == "$stage_record_parent"/stage.txt ]]
    (set -C; printf '%s\n' "$stage" >"$HUB_REVIEW_STAGE_RECORD")
fi
