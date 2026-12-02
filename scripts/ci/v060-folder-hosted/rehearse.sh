#!/bin/bash
set -euo pipefail
umask 077
[[ $RUNNER_ENVIRONMENT == github-hosted && $RUNNER_OS == Linux && $RUNNER_ARCH == X64 ]]
[[ $GITHUB_EVENT_NAME == push && $GITHUB_RUN_ATTEMPT == 1 && $GITHUB_REPOSITORY == brucerry/embedded-linux-diagnostic-hub ]]
[[ $GITHUB_REF == refs/heads/ci/v060-folder-shared-archive-20261202 ]]
test "$(git -C ../control rev-parse HEAD)" = "$GITHUB_SHA"
test "$(git rev-parse HEAD)" = 2192dccd5eb17772f632e64d27ead4a6698a51d1
test "$(git rev-parse HEAD^{tree})" = 239e2a4398fe884f7ea3417dbe376baebfdbef67
[[ $HUB_FOLDER_STAGE == "$HOME"/.folder-firstboot-hosted.* && ! -L $HUB_FOLDER_STAGE ]]
root=$(pwd -P)
ctl="$root/../control/scripts/ci/v060-folder-hosted"
work=/home/hub-install-ci
uid=21394
[[ ! -e "$work" && ! -L "$work" ]]
if getent passwd "$uid" >/dev/null || getent group "$uid" >/dev/null; then exit 1; fi
for tool in Xvfb xauth jq; do command -v "$tool" >/dev/null; done
foreign=$(readlink /proc/self/ns/net)
printf 'Prepare verified archive and unpacked inventory\n'
node --import tsx "$ctl/prepare.mjs" "$HUB_FOLDER_STAGE" >"$HUB_FOLDER_STAGE/prepare.json"
printf 'Candidate envelope: '; jq -c . "$HUB_FOLDER_STAGE/prepare.json"
count=$(jq -er '.files | select(type == "number" and . >= 1 and . <= 4096 and floor == .)' "$HUB_FOLDER_STAGE/prepare.json")
entry=$(jq -er '.installSHA256|select(test("^[0-9a-f]{64}$"))' "$HUB_FOLDER_STAGE/prepare.json")
exe=$(jq -er '.exeSHA256|select(test("^[0-9a-f]{64}$"))' "$HUB_FOLDER_STAGE/prepare.json")
descriptor=$(jq -er '.descriptorSHA256|select(test("^[0-9a-f]{64}$"))' "$HUB_FOLDER_STAGE/prepare.json")
sudo -n useradd --system --uid "$uid" --home-dir "$work" --shell /usr/sbin/nologin hub-install-ci
gid=$(id -g hub-install-ci)
f=release/Diagnostic-Hub-linux-x64.tar.gz
identity="$HUB_FOLDER_STAGE/archive.identity.json"
archive_sha=$(jq -er '.sha256|select(test("^[0-9a-f]{64}$"))' "$identity")
archive_bytes=$(jq -er '.bytes|select(type=="number" and .>0 and .<536870912 and floor==.)' "$identity")
assert_archive() {
  [[ -f "$f" && ! -L "$f" ]]
  test "$(stat -c %s -- "$f")" = "$archive_bytes"
  printf '%s  %s\n' "$archive_sha" "$f" | sha256sum -c -
}
retired() {
  local rc=0
  /usr/bin/pgrep -u "$uid" >/dev/null || rc=$?
  test "$rc" = 1
  [[ ! -e /tmp/.X11-unix/X181 && ! -e /tmp/.X181-lock ]]
}
provision() {
  [[ ! -e "$work" && ! -L "$work" ]]
  retired
  assert_archive
  sudo -n install -d -m0700 -o "$uid" -g "$gid" "$work" "$work/apps" "$work/config" "$work/data" "$work/result"
  sudo -n cp -a -- "$HUB_FOLDER_STAGE/envelope" "$work/envelope"
  sudo -n chown -R --no-dereference "$uid:$gid" "$work/envelope"
  for f in smoke.py firstboot.sh firstboot.py window-close.py busy.py repair.py transition.py remove.py; do
    sudo -n install -m0400 -o "$uid" -g "$gid" "$ctl/$f" "$work/$f"
  done
  printf 'private profile sentinel\n' | sudo -n tee "$work/config/sentinel" >/dev/null
  sudo -n chown "$uid:$gid" "$work/config/sentinel"
  sudo -n chmod 0600 "$work/config/sentinel"
}
sandbox=(sudo -n /usr/bin/unshare --net -- /usr/bin/setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs -- /usr/bin/env -i PATH=/usr/bin:/bin HOME="$work" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/data" LANG=C.UTF-8 OUTER_NETNS="$foreign" EXPECTED_ENTRY="$entry" EXPECTED_EXECUTABLE="$exe" EXPECTED_DESCRIPTOR="$descriptor" EXPECTED_FILES="$count")
firstboot() {
  timeout 8 "${sandbox[@]}" /bin/bash -c 'set -eu; test "$(stat -f -c %T /dev/shm)" = tmpfs; test -w /dev/shm; p=$(mktemp /dev/shm/hub-check.XXXXXX); rm -- "$p"; test "$(readlink /proc/self/ns/net)" != "$OUTER_NETNS"'
  timeout --kill-after=8 155 "${sandbox[@]}" /usr/bin/python3 -IB "$work/smoke.py"
  test "$(sudo -n cat "$work/result/stage.txt")" = passed
  test ! -e "$work/.cache"
  sudo -n install -d -m0700 -o "$uid" -g "$gid" "$work/.cache"
  timeout --kill-after=8 165 "${sandbox[@]}" /bin/bash "$work/firstboot.sh"
  test "$(sudo -n cat "$work/result/firstboot-stage.txt")" = firstboot-passed
}
trap 'rc=$?; printf "Installer stage: "; sudo -n cat "$work/result/stage.txt" 2>/dev/null || true; printf "First boot stage: "; sudo -n cat "$work/result/firstboot-stage.txt" 2>/dev/null || true; printf "Busy stage: "; sudo -n cat "$work/result/busy-stage.txt" 2>/dev/null || true; printf "Repair stage: "; sudo -n cat "$work/result/transition-stage.txt" 2>/dev/null || true; printf "Removal stage: "; sudo -n cat "$work/result/remove-stage.txt" 2>/dev/null || true; exit "$rc"' EXIT
provision
firstboot
printf 'Observe refusal while the exact installed Hub is running\n'
timeout --kill-after=8 165 "${sandbox[@]}" /bin/bash "$work/firstboot.sh" busy
test "$(sudo -n cat "$work/result/busy-stage.txt")" = busy-passed
printf 'Busy receipt: '; sudo -n head -c 8193 "$work/result/busy-receipt.json" | jq -ce 'select(.helperExit==78 and .releaseAcceptance==false and .ordinaryCloseObserved)'
printf 'Perform ordinary same-version repair after normal exit\n'
timeout --kill-after=8 155 "${sandbox[@]}" /usr/bin/python3 -IB "$work/repair.py"
test "$(sudo -n cat "$work/result/transition-stage.txt")" = repair-passed
printf 'Repair receipt: '; sudo -n head -c 8193 "$work/result/repair-receipt.json" | jq -ce 'select(.helperExit==0 and .releaseAcceptance==false and .exactPayloadsVerified)'

record_case() {
  local case_name=$1 hash
  assert_archive
  hash=$(sudo -n sha256sum "$work/result/firstboot-transcript" | cut -d' ' -f1)
  [[ $hash =~ ^[0-9a-f]{64}$ && ${ImageVersion:-} =~ ^[0-9]+([.][0-9]+)+$ ]]
  jq -nc --arg case "$case_name" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
    --arg image "$ImageVersion" --arg control "$GITHUB_SHA" --arg archive "$archive_sha" \
    --arg descriptor "$descriptor" --arg transcript "$hash" --argjson bytes "$archive_bytes" \
    '{case:$case,run:$run,attempt:$attempt,image:$image,controller:$control,archiveSHA256:$archive,
      archiveBytes:$bytes,descriptorSHA256:$descriptor,firstbootTranscriptSHA256:$transcript,releaseAcceptance:false}'
}
retired
record_case maintenance
prior=/home/hub-install-ci-maintenance-retained
[[ ! -e "$prior" && ! -L "$prior" ]]
# Keep the retired state for diagnostics. A fresh directory must appear at the exact path the fixture verifies.
sudo -n mv -T --no-clobber -- "$work" "$prior"
[[ ! -e "$work" && ! -L "$work" ]]
test "$(sudo -n cat "$prior/result/transition-stage.txt")" = repair-passed
provision
test "$(sudo -n stat -c %i "$work")" != "$(sudo -n stat -c %i "$prior")"
firstboot
timeout --kill-after=8 155 "${sandbox[@]}" /usr/bin/python3 -IB "$work/remove.py"
test "$(sudo -n cat "$work/result/remove-stage.txt")" = remove-passed
printf 'Removal receipt: '; sudo -n head -c 8193 "$work/result/remove-receipt.json" | jq -ce 'select(.helperExit==0 and .releaseAcceptance==false and .payloadAbsent and .settingsAndReportPreserved)'
retired
record_case removal
assert_archive
