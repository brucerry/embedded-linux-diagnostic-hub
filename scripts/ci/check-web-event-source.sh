#!/usr/bin/env bash
# Reject a mismatched workflow and source before installing the builder.
set -euo pipefail
[[ $# == 2 && ${GITHUB_REPOSITORY:-} == brucerry/embedded-linux-diagnostic-hub ]] || exit 2
[[ ${GITHUB_SHA:-} =~ ^[0-9a-f]{40}$ && $2 =~ ^[0-9a-f]{40}$ ]] || exit 2
[[ ${GITHUB_RUN_ID:-} =~ ^[1-9][0-9]{0,19}$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[1-9][0-9]{0,19}$ ]] || exit 2
[[ ${GITHUB_JOB:-} == web_archive ]] || exit 2
root="$(realpath -e -- "$1")"
git_read() { env -i PATH=/usr/bin:/bin LANG=C.UTF-8 GIT_NO_LAZY_FETCH=1 GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0 /usr/bin/git --no-replace-objects --no-pager -c core.fsmonitor=false -C "$root" "$@"; }
[[ $(git_read rev-parse --show-toplevel) == "$root" ]] || exit 2
[[ $(git_read rev-parse --verify HEAD) == "$GITHUB_SHA" ]] ||
    { echo 'Selected source HEAD differs from workflow event SHA.' >&2; exit 1; }
[[ $(git_read rev-parse --verify 'HEAD^{tree}') == "$2" ]] ||
    { echo 'Selected source tree differs from independently bound tree.' >&2; exit 1; }
printf '%s\n' 'Event and source identity match; source custody and package proof remain separate.'
