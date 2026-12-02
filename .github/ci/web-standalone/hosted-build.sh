#!/usr/bin/env bash
# Preserve real hosted event context for the producer, not for Vite/Git.
set -euo pipefail
mode=${1:?Specify prepare, probe, or build}
[[ "$mode" == prepare || "$mode" == probe || "$mode" == build ]]
test "$#" -eq 1
test "$GITHUB_ACTIONS" = true
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$RUNNER_OS" = Linux
test "$RUNNER_ARCH" = X64
test "$GITHUB_JOB" = hosted-web
test "$GITHUB_REPOSITORY" = brucerry/embedded-linux-diagnostic-hub
test "$GITHUB_REF" = refs/heads/review/v060-web-hosted-producer
test "$(id -u)" -ne 0
[[ "$GITHUB_RUN_ID" =~ ^[1-9][0-9]*$ && "$GITHUB_RUN_ATTEMPT" =~ ^[1-9][0-9]*$ ]]
git_path=$(realpath "$(command -v git)")
node_path=$(realpath "$(command -v node)")
root=$(realpath "$GITHUB_WORKSPACE")
test "$PWD" = "$root"
test "$("$git_path" rev-parse HEAD)" = "$GITHUB_SHA"
tree=$("$git_path" rev-parse 'HEAD^{tree}')
scratch="$RUNNER_TEMP/hub-web-owned-work"
if [[ "$mode" == prepare ]]; then
    mkdir -m 700 "$scratch"
    mkdir -m 700 "$scratch/out" "$scratch/vite" validation node_modules/.vite-temp
    printf '%s\n%s\n' "$GITHUB_SHA" "$tree" > "$scratch/source"
    exit
fi
test -d "$scratch/out" && test -d "$scratch/vite"
cmp -s "$scratch/source" <(printf '%s\n%s\n' "$GITHUB_SHA" "$tree")
ns_mode=hosted
outer_seconds=115
if [[ "$mode" == probe ]]; then ns_mode=probe; outer_seconds=40; fi
context=(
    "GITHUB_ACTIONS=$GITHUB_ACTIONS" "RUNNER_ENVIRONMENT=$RUNNER_ENVIRONMENT"
    "GITHUB_REPOSITORY=$GITHUB_REPOSITORY" "GITHUB_REF=$GITHUB_REF" "GITHUB_SHA=$GITHUB_SHA"
    "GITHUB_RUN_ID=$GITHUB_RUN_ID" "GITHUB_RUN_ATTEMPT=$GITHUB_RUN_ATTEMPT" "GITHUB_JOB=$GITHUB_JOB"
)
exec timeout "${outer_seconds}s" env -i PATH=/usr/bin:/bin LANG=C.UTF-8 TZ=UTC "${context[@]}" \
    unshare --user --map-root-user --net --pid --fork --mount --mount-proc \
    /bin/bash .github/ci/web-standalone/namespace.sh \
    "$root" "$node_path" "$git_path" "$GITHUB_SHA" "$tree" "$scratch" "$ns_mode"
