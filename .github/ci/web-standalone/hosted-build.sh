#!/usr/bin/env bash
# Preserve real hosted event context for the producer, not for Vite/Git.
set -euo pipefail
mark() {
    if [[ ${GITHUB_REF:-} = refs/heads/review/v060-web-cross-os-browsers ]]; then
        touch "$RUNNER_TEMP/hub-web-probe-$1"
    fi
}
test "$GITHUB_ACTIONS" = true
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$RUNNER_OS" = Linux
test "$RUNNER_ARCH" = X64
test "$GITHUB_JOB" = hosted-web
test "$GITHUB_REPOSITORY" = brucerry/embedded-linux-diagnostic-hub
case "$GITHUB_REF" in
    refs/heads/review/v060-web-hosted-producer|refs/heads/review/v060-web-same-job-chromium|refs/heads/review/v060-web-same-job-firefox|refs/heads/review/v060-web-one-zip-dual-browser|refs/heads/review/v060-web-cross-os-browsers) ;;
    *) exit 1 ;;
esac
mark event
test "$(id -u)" -ne 0
[[ "$GITHUB_RUN_ID" =~ ^[1-9][0-9]*$ && "$GITHUB_RUN_ATTEMPT" =~ ^[1-9][0-9]*$ ]]
git_path=$(realpath "$(command -v git)")
node_path=$(realpath "$(command -v node)")
root=$(realpath "$GITHUB_WORKSPACE")
test "$PWD" = "$root"
test "$("$git_path" rev-parse HEAD)" = "$GITHUB_SHA"
tree=$("$git_path" rev-parse 'HEAD^{tree}')
scratch="$RUNNER_TEMP/hub-web-owned-work"
mkdir -m 700 "$scratch"
mkdir -m 700 "$scratch/out" "$scratch/vite" validation node_modules/.vite-temp
mark work
context=(
    "GITHUB_ACTIONS=$GITHUB_ACTIONS" "RUNNER_ENVIRONMENT=$RUNNER_ENVIRONMENT"
    "GITHUB_REPOSITORY=$GITHUB_REPOSITORY" "GITHUB_REF=$GITHUB_REF" "GITHUB_SHA=$GITHUB_SHA"
    "GITHUB_RUN_ID=$GITHUB_RUN_ID" "GITHUB_RUN_ATTEMPT=$GITHUB_RUN_ATTEMPT" "GITHUB_JOB=$GITHUB_JOB"
)
outer_timeout=40s
if [[ "$GITHUB_REF" = refs/heads/review/v060-web-cross-os-browsers ]]; then outer_timeout=50s; fi
exec timeout "$outer_timeout" env -i PATH=/usr/bin:/bin LANG=C.UTF-8 TZ=UTC "${context[@]}" \
    unshare --user --map-root-user --net --pid --fork --mount --mount-proc \
    /bin/bash .github/ci/web-standalone/namespace.sh \
    "$root" "$node_path" "$git_path" "$GITHUB_SHA" "$tree" "$scratch" hosted
