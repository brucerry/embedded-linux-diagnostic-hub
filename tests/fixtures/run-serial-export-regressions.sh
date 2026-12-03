#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
test "$(node -v)" = v24.22.2
shopt -s nullglob
suites=(tests/{automation*,capture*,native-capture*,native-serial-export*,report-export*,serial*,memory-product-serial*}.test.ts)
(( ${#suites[@]} >= 60 ))
for required in \
  tests/native-serial-export-legacy.test.ts \
  tests/native-serial-export-cancel-prototype.test.ts \
  tests/native-serial-export-post-publication.test.ts \
  tests/native-serial-export-stale-cancel.test.ts; do
    [[ -f $required ]]
done
npm run build
node --import tsx --test --test-concurrency=2 --test-timeout=360000 "${suites[@]}"
