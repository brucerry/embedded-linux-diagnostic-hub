#!/bin/bash
set -euo pipefail
umask 077
[[ $# == 1 && ( $1 == core || $1 == transition ) ]]
phase=$1
[[ $RUNNER_ENVIRONMENT == github-hosted && $RUNNER_OS == Linux && $RUNNER_ARCH == X64 ]]
[[ $GITHUB_EVENT_NAME == push && $GITHUB_RUN_ATTEMPT == 1 && $GITHUB_REPOSITORY == brucerry/embedded-linux-diagnostic-hub ]]
[[ $GITHUB_REF == refs/heads/ci/v060-folder-shared-archive-20261202 ]]
test "$(git -C ../control rev-parse HEAD)" = "$GITHUB_SHA"
test "$(git rev-parse HEAD)" = 2192dccd5eb17772f632e64d27ead4a6698a51d1
test "$(git rev-parse HEAD^{tree})" = 239e2a4398fe884f7ea3417dbe376baebfdbef67
[[ $HUB_FOLDER_STAGE == "$HOME"/.folder-firstboot-hosted.* && ! -L $HUB_FOLDER_STAGE ]]
root=$(pwd -P)
ctl="$root/../control/scripts/ci/v060-folder-hosted"
for tool in Xvfb xauth jq; do command -v "$tool" >/dev/null; done
foreign=$(readlink /proc/self/ns/net)
printf 'Prepare verified archive and unpacked inventory\n'
if [[ $phase == core ]]; then
  [[ ! -e $HUB_FOLDER_STAGE/prepare.json && ! -L $HUB_FOLDER_STAGE/prepare.json ]]
  node --import tsx "$ctl/prepare.mjs" "$HUB_FOLDER_STAGE" >"$HUB_FOLDER_STAGE/prepare.json"
else
  [[ -f $HUB_FOLDER_STAGE/staged-before-native.txt && ! -L $HUB_FOLDER_STAGE/staged-before-native.txt ]]
  [[ -f $HUB_FOLDER_STAGE/prepare.json && ! -L $HUB_FOLDER_STAGE/prepare.json ]]
fi
printf 'Candidate envelope: '; jq -c . "$HUB_FOLDER_STAGE/prepare.json"
count=$(jq -er '.files | select(type == "number" and . >= 1 and . <= 4096 and floor == .)' "$HUB_FOLDER_STAGE/prepare.json")
entry=$(jq -er '.installSHA256|select(test("^[0-9a-f]{64}$"))' "$HUB_FOLDER_STAGE/prepare.json")
exe=$(jq -er '.exeSHA256|select(test("^[0-9a-f]{64}$"))' "$HUB_FOLDER_STAGE/prepare.json")
descriptor=$(jq -er '.descriptorSHA256|select(test("^[0-9a-f]{64}$"))' "$HUB_FOLDER_STAGE/prepare.json")
readonly archive_file=release/Diagnostic-Hub-linux-x64.tar.gz
identity="$HUB_FOLDER_STAGE/archive.identity.json"
archive_sha=$(jq -er '.sha256|select(test("^[0-9a-f]{64}$"))' "$identity")
archive_bytes=$(jq -er '.bytes|select(type=="number" and .>0 and .<536870912 and floor==.)' "$identity")
assert_archive() {
  [[ -f "$archive_file" && ! -L "$archive_file" ]]
  test "$(stat -c %s -- "$archive_file")" = "$archive_bytes"
  printf '%s  %s\n' "$archive_sha" "$archive_file" | sha256sum -c -
}
scope() {
  local adapters adapter
  case "$1" in
    maintenance) work=/home/hub-install-ci; account=hub-install-ci; uid=21394; display=181 ;;
    removal) work=/home/hub-remove-ci; account=hub-remove-ci; uid=21395; display=182 ;;
    transition) work=/home/hub-transition-ci; account=hub-transition-ci; uid=21396; display=183 ;;
    *) return 64 ;;
  esac
  printf 'Open isolated diagnostic scope: %s (UID %s, display %s)\n' "$1" "$uid" "$display"
  [[ ! -e "$work" && ! -L "$work" ]]
  [[ ! -e /tmp/.X11-unix/X$display && ! -L /tmp/.X11-unix/X$display && ! -e /tmp/.X$display-lock && ! -L /tmp/.X$display-lock ]]
  if getent passwd "$uid" >/dev/null || getent group "$uid" >/dev/null || getent passwd "$account" >/dev/null || getent group "$account" >/dev/null; then
    printf 'Diagnostic account slot already exists\n' >&2
    return 1
  fi
  assert_archive
  sudo -n useradd --system --uid "$uid" --user-group --home-dir "$work" --shell /usr/sbin/nologin "$account"
  gid=$(id -g "$account")
  sudo -n install -d -m0700 -o "$uid" -g "$gid" "$work" "$work/apps" "$work/config" "$work/data" "$work/result"
  sudo -n cp -a -- "$HUB_FOLDER_STAGE/envelope" "$work/envelope"
  sudo -n chown -R --no-dereference "$uid:$gid" "$work/envelope"
  if [[ $1 == transition ]]; then
    [[ $HUB_FOLDER_PREDECESSOR == "$HOME"/.hub-rebuild.rollback-intake.* && ! -L $HUB_FOLDER_PREDECESSOR ]]
    sudo -n cp -a -- "$HUB_FOLDER_PREDECESSOR/envelope-a" "$work/envelope-a"
    sudo -n chown -R --no-dereference "$uid:$gid" "$work/envelope-a"
  fi
  adapters=$(mktemp -d "$HUB_FOLDER_STAGE/adapters.XXXXXXXX")
  bash "$ctl/copy-fixture.sh" "$1" "$adapters"
  for adapter in "$adapters"/*; do
    sudo -n install -m0400 -o "$uid" -g "$gid" "$adapter" "$work/${adapter##*/}"
  done
  printf 'private profile sentinel\n' | sudo -n tee "$work/config/sentinel" >/dev/null
  sudo -n chown "$uid:$gid" "$work/config/sentinel"
  sudo -n chmod 0600 "$work/config/sentinel"
  sandbox=(sudo -n /usr/bin/unshare --net -- /usr/bin/setpriv --reuid="$uid" --regid="$gid" --clear-groups --no-new-privs -- /usr/bin/env -i PATH=/usr/bin:/bin HOME="$work" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/data" LANG=C.UTF-8 OUTER_NETNS="$foreign" EXPECTED_ENTRY="$entry" EXPECTED_EXECUTABLE="$exe" EXPECTED_DESCRIPTOR="$descriptor" EXPECTED_FILES="$count")
}
show_firstboot_failure() {
  local rc=$1
  if (( rc != 0 )) && sudo -n -u "$account" test -f "$work/result/firstboot-failure.json"; then
    printf 'First-boot failure witness: '
    sudo -n -u "$account" head -c 2049 "$work/result/firstboot-failure.json" | jq -ce '
      select(.kind=="firstboot_failure_witness") |
      select(([.consentSent,.directAppObserved,.confirmationArchived,.windowCloseRequested,.ptyEof,.retainedOwnership,.privateDisplayAuthorized,.shmWritableAtPreflight]|all(type=="boolean")) and (.helperExit==null or (.helperExit|type)=="number")) |
      {kind,consentSent,directAppObserved,confirmationArchived,windowCloseRequested,ptyEof,helperExit,retainedOwnership,privateDisplayAuthorized,shmWritableAtPreflight}' || true
  fi
  return 0
}
firstboot() {
  timeout 8 "${sandbox[@]}" /bin/bash -c 'set -eu; test "$(stat -f -c %T /dev/shm)" = tmpfs; test -w /dev/shm; p=$(mktemp /dev/shm/hub-check.XXXXXX); rm -- "$p"; test "$(readlink /proc/self/ns/net)" != "$OUTER_NETNS"'
  timeout --kill-after=8 155 "${sandbox[@]}" /usr/bin/python3 -IB "$work/smoke.py"
  test "$(sudo -n cat "$work/result/stage.txt")" = passed
  test ! -e "$work/.cache"
  sudo -n install -d -m0700 -o "$uid" -g "$gid" "$work/.cache"
  timeout --kill-after=8 165 "${sandbox[@]}" /bin/bash "$work/firstboot.sh"
  test "$(sudo -n cat "$work/result/firstboot-stage.txt")" = firstboot-passed
}
record_case() {
  local case_name=$1 hash predecessor_hash=""
  if [[ $case_name == transition ]]; then
    predecessor_hash=$(jq -er '.archive.sha256|select(.=="f4436c5c0b22db37196a634b994712cfaa6994ffff081f22abcd29bb14674971")' "$HUB_FOLDER_STAGE/predecessor.json")
  fi
  assert_archive
  hash=$(sudo -n sha256sum "$work/result/firstboot-transcript" | cut -d' ' -f1)
  [[ $hash =~ ^[0-9a-f]{64}$ && ${ImageVersion:-} =~ ^[0-9]+([.][0-9]+)+$ ]]
  jq -nc --arg case "$case_name" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
    --arg image "$ImageVersion" --arg control "$GITHUB_SHA" --arg archive "$archive_sha" \
    --arg descriptor "$descriptor" --arg transcript "$hash" --argjson bytes "$archive_bytes" \
    --arg fixture "$account" --argjson uid "$uid" --argjson display "$display" --arg predecessor "$predecessor_hash" \
    '{case:$case,run:$run,attempt:$attempt,image:$image,controller:$control,archiveSHA256:$archive,
      archiveBytes:$bytes,fixture:$fixture,fixtureUid:$uid,displayNumber:$display,descriptorSHA256:$descriptor,firstbootTranscriptSHA256:$transcript,releaseAcceptance:false}
      + (if $predecessor=="" then {} else {predecessorArchiveSHA256:$predecessor,firstbootTarget:"predecessor"} end)'
}

if [[ $phase == core ]]; then
  assert_archive
  [[ $(jq -er '.archive.sha256' "$HUB_FOLDER_STAGE/prepare.json") == "$archive_sha" ]]
  [[ $(jq -er '.archive.bytes' "$HUB_FOLDER_STAGE/prepare.json") == "$archive_bytes" ]]
  [[ ! -e $HUB_FOLDER_STAGE/staged-before-native.txt && ! -L $HUB_FOLDER_STAGE/staged-before-native.txt ]]
  printf '%s\n' "$GITHUB_RUN_ID/$GITHUB_RUN_ATTEMPT/$GITHUB_SHA/$archive_sha/$descriptor" >"$HUB_FOLDER_STAGE/staged-before-native.txt"
scope maintenance
trap 'rc=$?; show_firstboot_failure "$rc"; printf "Installer stage: "; sudo -n cat "$work/result/stage.txt" 2>/dev/null || true; printf "First boot stage: "; sudo -n cat "$work/result/firstboot-stage.txt" 2>/dev/null || true; printf "Busy stage: "; sudo -n cat "$work/result/busy-stage.txt" 2>/dev/null || true; printf "Repair stage: "; sudo -n cat "$work/result/transition-stage.txt" 2>/dev/null || true; printf "Removal stage: "; sudo -n cat "$work/result/remove-stage.txt" 2>/dev/null || true; exit "$rc"' EXIT
firstboot
printf 'Observe refusal while the exact installed Hub is running\n'
timeout --kill-after=8 165 "${sandbox[@]}" /bin/bash "$work/firstboot.sh" busy
test "$(sudo -n cat "$work/result/busy-stage.txt")" = busy-passed
printf 'Busy receipt: '; sudo -n head -c 8193 "$work/result/busy-receipt.json" | jq -ce 'select(.helperExit==78 and .releaseAcceptance==false and .ordinaryCloseObserved)'
printf 'Perform ordinary same-version repair after normal exit\n'
timeout --kill-after=8 155 "${sandbox[@]}" /usr/bin/python3 -IB "$work/repair.py"
test "$(sudo -n cat "$work/result/transition-stage.txt")" = repair-passed
printf 'Repair receipt: '; sudo -n head -c 8193 "$work/result/repair-receipt.json" | jq -ce 'select(.helperExit==0 and .releaseAcceptance==false and .exactPayloadsVerified)'

record_case maintenance
maintenance_home=$work
trap - EXIT
scope removal
trap 'rc=$?; show_firstboot_failure "$rc"; printf "Installer stage: "; sudo -n cat "$work/result/stage.txt" 2>/dev/null || true; printf "First boot stage: "; sudo -n cat "$work/result/firstboot-stage.txt" 2>/dev/null || true; printf "Busy stage: "; sudo -n cat "$work/result/busy-stage.txt" 2>/dev/null || true; printf "Repair stage: "; sudo -n cat "$work/result/transition-stage.txt" 2>/dev/null || true; printf "Removal stage: "; sudo -n cat "$work/result/remove-stage.txt" 2>/dev/null || true; exit "$rc"' EXIT
[[ "$(sudo -n stat -c '%d:%i' "$work")" != "$(sudo -n stat -c '%d:%i' "$maintenance_home")" ]]
firstboot
timeout --kill-after=8 155 "${sandbox[@]}" /usr/bin/python3 -IB "$work/remove.py"
test "$(sudo -n cat "$work/result/remove-stage.txt")" = remove-passed
printf 'Removal receipt: '; sudo -n head -c 8193 "$work/result/remove-receipt.json" | jq -ce 'select(.helperExit==0 and .releaseAcceptance==false and .payloadAbsent and .settingsAndReportPreserved)'
record_case removal
assert_archive
[[ ! -e $HUB_FOLDER_STAGE/core-complete.txt && ! -L $HUB_FOLDER_STAGE/core-complete.txt ]]
printf '%s\n' "$GITHUB_RUN_ID/$GITHUB_RUN_ATTEMPT/$GITHUB_SHA/$archive_sha/$descriptor" >"$HUB_FOLDER_STAGE/core-complete.txt"
exit 0
fi

# The exact run, archive and descriptor must agree across the explicit workflow steps.
expected="$GITHUB_RUN_ID/$GITHUB_RUN_ATTEMPT/$GITHUB_SHA/$archive_sha/$descriptor"
[[ "$(stat -c %s "$HUB_FOLDER_STAGE/staged-before-native.txt")" -le 512 ]]
[[ "$(cat "$HUB_FOLDER_STAGE/staged-before-native.txt")" == "$expected" ]]
assert_archive
if [[ -e $HUB_FOLDER_STAGE/core-complete.txt || -L $HUB_FOLDER_STAGE/core-complete.txt ]]; then
  [[ -f $HUB_FOLDER_STAGE/core-complete.txt && ! -L $HUB_FOLDER_STAGE/core-complete.txt ]]
  [[ "$(stat -c %s "$HUB_FOLDER_STAGE/core-complete.txt")" -le 512 ]]
  [[ "$(cat "$HUB_FOLDER_STAGE/core-complete.txt")" == "$expected" ]]
  printf 'Stock maintenance and fresh removal completed before transition.\n'
else
  printf 'Stock core incomplete; transition evidence remains independent and cannot qualify the cohort.\n'
fi

# Install A in a third private account. The transition itself still consumes B from the one staged build.
trap - EXIT
scope_transition() {
  local entry=3240a0495b55313486c5f8e7078af35baa9b01d378ca976f371dcbf752a474a7
  local exe=9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b
  local descriptor=a0642b7260972b2d769eb345b94503cbe16314513b6060e06332138c1f2cbc0d
  local count=80
  jq -e --arg descriptor "$descriptor" --arg entry "$entry" --argjson count "$count" \
    'select(.sourceCommit=="f30d8780919ea777fd72952b3e4442bb896e39d2" and .descriptorSHA256==$descriptor and .installSHA256==$entry and .files==$count and .releaseAcceptance==false)' \
    "$HUB_FOLDER_STAGE/predecessor.json" >/dev/null
  scope transition
}
scope_transition
trap 'rc=$?; show_firstboot_failure "$rc"; printf "Transition stage: "; sudo -n cat "$work/result/transition-stage.txt" 2>/dev/null || true; printf "Predecessor install stage: "; sudo -n cat "$work/result/stage.txt" 2>/dev/null || true; printf "Predecessor first boot stage: "; sudo -n cat "$work/result/firstboot-stage.txt" 2>/dev/null || true; exit "$rc"' EXIT
firstboot
printf '%s  %s\n' "$descriptor" "$work/envelope/diagnostic-hub-setup-payload.json" | sudo -n sha256sum -c -
timeout --kill-after=8 295 "${sandbox[@]}" /usr/bin/python3 -IB "$work/upgrade-rollback.py"
test "$(sudo -n cat "$work/result/transition-stage.txt")" = transition-passed
printf 'Transition receipt: '; sudo -n head -c 8193 "$work/result/transition-receipt.json" | jq -ce --argjson stagedFiles "$count" 'select(.releaseAcceptance==false and .restoredFiles==80 and .retainedCandidateFiles==$stagedFiles and .settingsAndReportUnchanged and .originalJournalUnchanged and .originalInstallationRecordRestored)'
record_case transition
assert_archive
