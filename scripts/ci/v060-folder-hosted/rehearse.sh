#!/bin/bash
set -euo pipefail
umask 077
[[ $# == 1 && ( $1 == stock || $1 == projected ) ]]
mode=$1
[[ $RUNNER_ENVIRONMENT == github-hosted && $RUNNER_OS == Linux && $RUNNER_ARCH == X64 ]]
[[ $GITHUB_EVENT_NAME == push && $GITHUB_RUN_ATTEMPT == 1 && $GITHUB_REPOSITORY == brucerry/embedded-linux-diagnostic-hub ]]
[[ $GITHUB_REF == refs/heads/ci/v060-firstboot-retained-evidence-20261202 ]]
test "$(git -C ../control rev-parse HEAD)" = "$GITHUB_SHA"
test "$(git rev-parse HEAD)" = 2192dccd5eb17772f632e64d27ead4a6698a51d1
test "$(git rev-parse HEAD^{tree})" = 239e2a4398fe884f7ea3417dbe376baebfdbef67
[[ $HUB_FOLDER_STAGE == "$HOME"/.folder-firstboot-hosted.* && ! -L $HUB_FOLDER_STAGE ]]
root=$(pwd -P)
ctl="$root/../control/scripts/ci/v060-folder-hosted"
for tool in Xvfb xauth jq; do command -v "$tool" >/dev/null; done
foreign=$(readlink /proc/self/ns/net)
printf 'Prepare verified archive and unpacked inventory\n'
if [[ $mode == stock ]]; then
  [[ ! -e $HUB_FOLDER_STAGE/prepare.json && ! -L $HUB_FOLDER_STAGE/prepare.json ]]
  node --import tsx "$ctl/prepare.mjs" "$HUB_FOLDER_STAGE" >"$HUB_FOLDER_STAGE/prepare.json"
else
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
  local adapters adapter name
  case "$1" in
    projected) work=/home/hub-projected-ci; account=hub-projected-ci; uid=21397; display=184 ;;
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
  if [[ $1 == projected ]]; then
    for adapter in smoke.py firstboot.sh firstboot-projected.py window-close.py firstboot-entry.cjs firstboot-diagnostic.cjs; do
      name=$adapter
      [[ $name != firstboot-projected.py ]] || name=firstboot.py
      sed -e 's@/home/hub-install-ci@/home/hub-projected-ci@g' -e 's/21394/21397/g' -e 's/181/184/g' -- "$ctl/$adapter" >"$adapters/$name"
    done
  else
    bash "$ctl/copy-fixture.sh" "$1" "$adapters"
  fi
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
[[ $(jq -er '.archive.sha256' "$HUB_FOLDER_STAGE/prepare.json") == "$archive_sha" ]]
[[ $(jq -er '.archive.bytes' "$HUB_FOLDER_STAGE/prepare.json") == "$archive_bytes" ]]
printf 'Paired diagnostic mode=%s archive=%s run=%s attempt=%s image=%s\n' "$mode" "$archive_sha" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "${ImageVersion:-unknown}"
if [[ $mode == stock ]]; then
  scope maintenance
else
  scope projected
fi
final_receipt() {
  local rc=$?
  show_firstboot_failure "$rc"
  printf 'Diagnostic stage: '; sudo -n -u "$account" head -c 128 "$work/result/firstboot-stage.txt" || true
  if sudo -n -u "$account" test -f "$work/result/firstboot-transcript"; then
    sudo -n -u "$account" head -c 32768 "$work/result/firstboot-transcript" | \
        python3 -IB "$ctl/read-retained-witness.py" || printf "Diagnostic receipt malformed.\n"
  fi
  exit "$rc"
}
trap final_receipt EXIT
firstboot
assert_archive
printf '%s first boot completed; release acceptance false.\n' "$mode"
