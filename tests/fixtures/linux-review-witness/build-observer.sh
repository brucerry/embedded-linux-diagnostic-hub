#!/bin/bash
set -euo pipefail
cd /product
test "$(node -v)" = v24.22.3
test -x ./node_modules/.bin/esbuild
python3 /fixture/instrument.py
./node_modules/.bin/esbuild scripts/linux-setup-install.cts --bundle --platform=node --format=cjs --outfile=/out/observer.cjs --external:electron --external:ssh2
node --check /out/observer.cjs
