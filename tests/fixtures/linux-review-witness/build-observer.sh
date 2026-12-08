#!/bin/bash
set -euo pipefail
cd /product
test "$(node -v)" = v24.22.3
test -d node_modules && test ! -L node_modules
test -x ./node_modules/.bin/esbuild
python3 /fixture/instrument.py
./node_modules/.bin/esbuild scripts/linux-setup-install.cts --bundle --platform=node --format=cjs --outfile=/out/observer.cjs --external:electron --external:ssh2
node --check /out/observer.cjs
printf '%s  %s\n' d04fc087ca18230d2fd3eff0e2fbbe9b8592b1caccca2ab58f5044f6461b21ef /out/observer.cjs | sha256sum -c -
