#!/bin/bash
set -euo pipefail
umask 022
[[ $RUNNER_ENVIRONMENT == github-hosted && $RUNNER_OS == Linux && $RUNNER_ARCH == X64 ]]
[[ $GITHUB_EVENT_NAME == push && $GITHUB_RUN_ATTEMPT == 1 && $GITHUB_REPOSITORY == brucerry/embedded-linux-diagnostic-hub ]]
[[ $GITHUB_REF == refs/heads/ci/v060-firstboot-retained-evidence-20261202 ]]
test "$(git -C ../control rev-parse HEAD)" = "$GITHUB_SHA"
test "$(git rev-parse HEAD)" = 2192dccd5eb17772f632e64d27ead4a6698a51d1
test "$(git rev-parse HEAD^{tree})" = 239e2a4398fe884f7ea3417dbe376baebfdbef67
test -z "$(git status --porcelain --untracked-files=all)"
test "$(node --version)" = v24.22.2
printf '%s  %s\n' 904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52 "$(realpath "$(command -v node)")" | sha256sum -c -
npm ci --ignore-scripts --no-audit --no-fund
node scripts/verify-shipping-ssh2.cjs
test "$(node -p 'require("./node_modules/electron/package.json").version')" = 44.5.1
stage=$(mktemp -d "$HOME/.folder-firstboot-hosted.XXXXXXXX")
curl -fLsS --proto '=https' --max-time 120 https://github.com/electron/electron/releases/download/v44.5.1/electron-v44.5.1-linux-x64.zip -o "$stage/electron.zip"
printf '%s  %s\n' 5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5 "$stage/electron.zip" | sha256sum -c -
mkdir "$stage/electron-dist"
unzip -q "$stage/electron.zip" -d "$stage/electron-dist"
npm run build
bash ../control/scripts/ci/v060-folder-hosted/native-build.sh "$PWD" "$stage"
node node_modules/electron-builder/out/cli/cli.js --linux tar.gz --x64 --publish never --config.electronDist="$stage/electron-dist"
git diff --exit-code HEAD
f=release/Diagnostic-Hub-linux-x64.tar.gz
[[ -f "$f" && ! -L "$f" ]]
gzip -t "$f"
chmod a-w -- "$f"
printf '{"bytes":%s,"sha256":"%s"}\n' "$(stat -c %s "$f")" "$(sha256sum "$f" | cut -d' ' -f1)" >"$stage/archive.identity.json"
printf 'HUB_FOLDER_STAGE=%s\n' "$stage" >>"$GITHUB_ENV"
