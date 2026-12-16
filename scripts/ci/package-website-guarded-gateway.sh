#!/usr/bin/env bash
# Draft source/build placement for the existing Website job. This cannot emit runtime qualification.
set -euo pipefail
root=$(pwd -P)
: "${GITHUB_WORKSPACE:?}" "${GITHUB_SHA:?}" "${RUNNER_TEMP:?}"
test "$root" = "$(realpath "$GITHUB_WORKSPACE")"
test "$GITHUB_SHA" = "$(git rev-parse HEAD)"
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = Linux
test "${RUNNER_ARCH:-}" = X64
test "$(node -p 'require("./package.json").version')" = 0.6.0
test -d release && test ! -L release
private=$(mktemp -d "$RUNNER_TEMP/hub-website-gateway.XXXXXXXX")
trap 'rm -rf -- "$private"' EXIT
storage="$private/source"
mkdir -m 700 "$storage"
git archive "$GITHUB_SHA" | tar -xf - -C "$storage"
(
  cd "$storage"
  node scripts/ci/verify-guarded-gateway-source.mjs
  npm ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund --fetch-retries=0
  node scripts/ci/run-guarded-gateway-buildonly.mjs
)
node --input-type=module - "$storage/release" "$root/release" <<'NODE'
import {placeGuardedArchive} from './scripts/ci/place-guarded-gateway.mjs';
console.log(JSON.stringify(await placeGuardedArchive(process.argv[2],process.argv[3])));
NODE
