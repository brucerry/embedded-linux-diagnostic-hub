#!/bin/bash
set -euo pipefail
cd /product
test "$(node -v)" = v24.22.3
test -d node_modules && test ! -L node_modules
test -x ./node_modules/.bin/esbuild
test -f tsconfig.json && test ! -L tsconfig.json
./node_modules/.bin/esbuild scripts/linux-setup-install.cts --bundle --platform=node --format=cjs --outfile=/out/baseline.cjs --external:electron --external:ssh2
printf '%s  %s\n' 9d077ee6ac5013ecda24a3aa9127f55b7aa21f7409170f5309a45211f6c4f9d1 /out/baseline.cjs | sha256sum -c -
python3 /fixture/instrument.py
./node_modules/.bin/esbuild scripts/linux-setup-install.cts --bundle --platform=node --format=cjs --outfile=/out/observer.cjs --external:electron --external:ssh2
node --check /out/observer.cjs
printf '%s  %s\n' bba99ee2acbbb83d1360ce24eea5a64fef5d4f30a4322b5895aea49673d52270 /out/observer.cjs | sha256sum -c -
