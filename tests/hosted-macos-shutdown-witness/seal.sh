#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$#" -eq 1
test "$GITHUB_ACTIONS" = true
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$(uname -s)" = Darwin
case "$HUB_MAC_ARCH" in arm64|x64) ;; *) exit 64;; esac
test "$HUB_TEST_CONTROLLER_SHA" = "$GITHUB_SHA"
receipt=$1
here="$(cd -- "$(dirname -- "$0")" && pwd -P)"
scratch="$(mktemp -d "$RUNNER_TEMP/hub-mac-custody.XXXXXXXX")"
fingerprint=2439EB1FA2FDDEFC7620C629CE6C0A185CBA3C6C
mkdir -m 700 "$scratch/gpg"
base64 -D -i "$here/custody-receiver-public.b64" -o "$scratch/custody-public.gpg"
gpg --homedir "$scratch/gpg" --batch --no-tty --import "$scratch/custody-public.gpg"
actual="$(gpg --homedir "$scratch/gpg" --batch --with-colons --list-keys | awk -F: '$1=="fpr"{print $10}')"
test "$actual" = "$fingerprint"
test -z "$(gpg --homedir "$scratch/gpg" --batch --with-colons --list-secret-keys|awk -F: '$1=="sec"{print $1}')"
helper="$(git show HEAD:public/download-run-macos.sh | shasum -a 256 | awk '{print $1}')"
test "$(git rev-parse HEAD)" = "$HUB_PRODUCT_SHA"
python3 -IB "$here/seal_contract.py" release "$HUB_MAC_ARCH" "$HUB_PRODUCT_SHA" "$receipt" "$GITHUB_RUN_ID" "$HUB_TEST_CONTROLLER_SHA" "$helper" "$scratch/receipt.zip" > "$scratch/validated.json"
cipher="$RUNNER_TEMP/hub-mac-tested-$HUB_MAC_ARCH.gpg"
test ! -e "$cipher" && test ! -L "$cipher"
gpg --homedir "$scratch/gpg" --batch --no-tty --trust-model always --recipient "$fingerprint" --compress-algo none --cipher-algo AES256 --force-mdc --output "$cipher" --encrypt "$scratch/receipt.zip"
python3 -IB - "$cipher" "$scratch/validated.json" <<'PY'
from pathlib import Path
import hashlib,json,sys
p=Path(sys.argv[1]); d=json.loads(Path(sys.argv[2]).read_text())
assert p.is_file() and not p.is_symlink() and 100<p.stat().st_size<540000000
h=hashlib.sha256()
with p.open("rb") as f:
 for b in iter(lambda:f.read(1048576),b""):h.update(b)
print("::notice title=Same-run encrypted macOS custody::"+json.dumps(d|{"encryptedBytes":p.stat().st_size,"encryptedSHA256":h.hexdigest()},separators=(",",":")))
PY
