#!/bin/bash
set -euo pipefail
umask 077
[[ $RUNNER_ENVIRONMENT == github-hosted && $RUNNER_OS == Linux && $RUNNER_ARCH == X64 ]]
[[ $GITHUB_EVENT_NAME == push && $GITHUB_RUN_ATTEMPT == 1 && $GITHUB_REPOSITORY == brucerry/embedded-linux-diagnostic-hub ]]
[[ $GITHUB_REF == refs/heads/ci/v060-folder-shared-archive-20261202 ]]
[[ $HUB_FOLDER_STAGE == "$HOME"/.folder-firstboot-hosted.* && -d $HUB_FOLDER_STAGE && ! -L $HUB_FOLDER_STAGE ]]
[[ -f $HUB_FOLDER_STAGE/staged-before-native.txt && ! -L $HUB_FOLDER_STAGE/staged-before-native.txt ]]
[[ "$(stat -c %s "$HUB_FOLDER_STAGE/staged-before-native.txt")" -le 512 ]]
archive_sha=$(jq -er '.sha256 | select(test("^[a-f0-9]{64}$"))' "$HUB_FOLDER_STAGE/archive.identity.json")
descriptor=$(jq -er '.descriptorSHA256 | select(test("^[a-f0-9]{64}$"))' "$HUB_FOLDER_STAGE/prepare.json")
[[ "$(cat "$HUB_FOLDER_STAGE/staged-before-native.txt")" == "$GITHUB_RUN_ID/$GITHUB_RUN_ATTEMPT/$GITHUB_SHA/$archive_sha/$descriptor" ]]
[[ $(jq -er '.archive.sha256' "$HUB_FOLDER_STAGE/prepare.json") == "$archive_sha" ]]
history=$(realpath ../history)
ctl=$(realpath ../control)
[[ $(git -C "$ctl" rev-parse HEAD) == "$GITHUB_SHA" ]]
[[ $(git rev-parse HEAD) == 2192dccd5eb17772f632e64d27ead4a6698a51d1 ]]
[[ $(git rev-parse 'HEAD^{tree}') == 239e2a4398fe884f7ea3417dbe376baebfdbef67 ]]
[[ $(git -C "$history" rev-parse HEAD) == 4483a8e4633d0c8b6d3ba0d2001a1f701bf68f9f ]]
[[ -z $(git -C "$history" status --porcelain --untracked-files=all) ]]
for sha in c7ce943cb42c423f360bcb1fb71e9d5ba259b5c8 f30d8780919ea777fd72952b3e4442bb896e39d2; do
  git -C "$history" merge-base --is-ancestor "$sha" HEAD
done
legacy="$history/scripts/ci/linux-installer-native-lifecycle/integrated/build-predecessor.sh"
printf '%s  %s\n' afa241d6453683faa07a9afdaebe80cef4108cfad24e9cab4de3a9f17a58fdde "$legacy" | sha256sum -c -
if ! command -v bwrap >/dev/null; then
  sudo -n apt-get update -qq
  sudo -n apt-get install -y --no-install-recommends bubblewrap
fi
[[ -x /usr/bin/bwrap && ! -u /usr/bin/bwrap && ! -g /usr/bin/bwrap ]]
base=$(mktemp -d "$HOME/.hub-rebuild.rollback-base.XXXXXXXX")
predecessor=$(mktemp -d "$HOME/.hub-rebuild.rollback-predecessor.XXXXXXXX")
intake=$(mktemp -d "$HOME/.hub-rebuild.rollback-intake.XXXXXXXX")
python3 -IB "$history/scripts/ci/linux-installer-rebuild/rebuild.py" --root "$base"
bash "$legacy" "$history" "$base" "$base/sdk/bin/node" "$predecessor"
node --import tsx "$ctl/scripts/ci/v060-folder-hosted/prepare-predecessor.mjs" \
  "$predecessor/Diagnostic-Hub-linux-x64.tar.gz" "$intake" >"$HUB_FOLDER_STAGE/predecessor.json"
jq -ce 'select(.files==80 and .installed==false and .releaseAcceptance==false)' "$HUB_FOLDER_STAGE/predecessor.json"
printf 'HUB_FOLDER_PREDECESSOR=%s\n' "$intake" >>"$GITHUB_ENV"
