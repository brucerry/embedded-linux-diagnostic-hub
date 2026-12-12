#!/usr/bin/env bash
set -euo pipefail
umask 077
kit=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")")
repo=$(realpath -- "$1"); work=$(realpath -- "$2")
[[ -d "$work" && $(stat -c '%u:%a' "$work") == "$(id -u):700" && -z $(ls -A "$work") && $(id -u) != 0 ]]
base=84eaa2f27949c3964950bea0f371b512aab75d91
[[ $(git -C "$repo" rev-parse "$base^{tree}") == e7fc38f30ae099fb966899d8881c383d4e77393b ]]
mkdir "$work/source"
git -C "$repo" archive "$base" | tar -xf - -C "$work/source"
cd "$work/source"
printf '%s\n' '8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d  package-lock.json' | sha256sum -c -
if [[ -n ${3:-} ]]; then
  # Local replay only. The hosted runner always installs the frozen lock in scratch.
  [[ ${GITHUB_ACTIONS:-} != true ]]
  deps=$(realpath -- "$3")
  cmp "$deps/package-lock.json" package-lock.json
  cp -a --reflink=auto "$deps/node_modules" node_modules
else
  npm ci --ignore-scripts --no-audit --no-fund
fi
[[ $(node_modules/.bin/esbuild --version) == 0.28.2 ]]
cp "$kit"/overlay/* tests/fixtures/
cp "$kit"/{seed-canary.ts,read-sealed-canary.ts,quit-verdict.ts} tests/fixtures/
node --import tsx tests/fixtures/compile-private-save.mts
node "$kit/build-desktop.mjs" "$work" "$work/source" >"$work/renderer.log" 2>&1
node "$kit/assemble.mjs" "$work/source" "$work/output" "$work/dist-desktop" "$work/app"
node --check "$work/app/dist-electron/main.cjs"
node --check "$work/app/dist-electron/preload.cjs"
node_modules/.bin/esbuild tests/fixtures/seed-canary.ts tests/fixtures/quit-verdict.ts --platform=node --target=node18 --bundle --outdir="$work/helpers" --out-extension:.js=.cjs
node_modules/.bin/asar pack "$work/app" "$work/app.asar"
node_modules/.bin/asar list "$work/app.asar" >"$work/asar-paths"
grep -Fx /dist-electron/main.cjs "$work/asar-paths" >/dev/null
grep -Fx /dist/index.html "$work/asar-paths" >/dev/null
! grep -E '(\.node$|/test/|fixture.*key)' "$work/asar-paths"
sha256sum "$work/app.asar" "$work/helpers/"*.cjs
