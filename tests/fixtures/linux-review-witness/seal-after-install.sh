#!/usr/bin/env bash
# Called only after the existing host install command, pipe status and container retirement verify.
set -euo pipefail
umask 077
[[ "$#" = 3 ]]
work="$1"
fixture="$2"
native_trace="$3"
[[ "$work" = "$RUNNER_TEMP"/hub-frozen-replay.* && -d "$work" && ! -L "$work" ]]
[[ "$native_trace" = "$work/fresh-install.stdout" && -f "$native_trace" && ! -L "$native_trace" ]]
[[ "$(stat -c '%u:%g:%a:%h' -- "$native_trace")" = "$(id -u):$(id -g):600:1" ]]
test "$(stat -c '%s' -- "$native_trace")" -le 65536
descriptor="$work/runtime-project/envelope/diagnostic-hub-setup-payload.json"
archive="$work/out/Diagnostic-Hub-linux-x64.tar.gz"
test "$(stat -c '%s' -- "$archive")" = 125178786
printf '%s  %s\n' cc77f61dccf5c035d48d8e22ea2a07dfede8a02943db480ba5bc5019897517dd "$archive" | sha256sum -c --status -
out="$work/guest-input"
install -d -m 0700 "$out"
markers="$work/fresh-install.handoff"
set -o noclobber
grep -E '^FRESH_INSTALL_(EXPECTED_PROMPT_CONFIRMED|PROCESS_RESULT |PAYLOAD_AND_RETIREMENT_OK )' -- "$native_trace" > "$markers"
set +o noclobber
printf '%s\n' FRESH_INSTALL_TEST_CONTAINER_RETIRED >> "$markers"
python3 -BEs "$fixture/publish.py" --home "$work/fresh-home" --descriptor "$descriptor" --markers "$markers" --output "$out"
