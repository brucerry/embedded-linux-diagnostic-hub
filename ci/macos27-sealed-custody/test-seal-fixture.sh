#!/usr/bin/env bash
set -euo pipefail
umask 077
base=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
w=$(mktemp -d /tmp/hub-seal-fixture.XXXXXXXX);trap 'rm -rf -- "$w"' EXIT
mkdir -m700 "$w/key" "$w/release" "$w/out" "$w/bad"
gpg --homedir "$w/key" --batch --quiet --pinentry-mode loopback --passphrase '' --quick-generate-key 'Inert Hub custody test' rsa2048 encr 1d
key=$(gpg --homedir "$w/key" --with-colons --list-keys 2>/dev/null|awk -F: '$1=="fpr"{print $10;exit}')
test "${#key}" = 40
gpg --homedir "$w/key" --batch --export "$key" > "$w/public.gpg"
python3 - "$w/release" <<'PY'
import hashlib,json,pathlib,sys,zipfile
p=pathlib.Path(sys.argv[1]);s="84eaa2f27949c3964950bea0f371b512aab75d91";name="Diagnostic-Hub-macos-arm64.zip"
with zipfile.ZipFile(p/name,"x") as z:z.writestr("INERT.txt","synthetic custody verifier")
h=hashlib.sha256((p/name).read_bytes()).hexdigest()
(p/(name+".sha256")).write_text(h+"  "+name+"\n")
(p/"macos-build-info-arm64.json").write_text(json.dumps({"arch":"arm64","version":"0.6.0","source":s,"commit":s,"asset":name,"sha256":h,"signature":"ad-hoc","notarized":False,"gatekeeperDownloadedAppQualified":False}))
PY
p="$base/seal-mac-candidate.py"
python3 -B "$p" "$w/release" "$w/out" "$w/public.gpg" "$key" 123 1 c562e946d6dc29a671a8f64d5634320ce8884889
gpg --homedir "$w/key" --batch --quiet --decrypt "$w/out/hub-mac-arm64-candidate.zip.gpg" > "$w/unsealed"
cmp "$w/unsealed" "$w/release/Diagnostic-Hub-macos-arm64.zip"
mkdir -m700 "$w/verified" "$w/refused"
reader="$base/verify-received-candidate.py"
controller=c562e946d6dc29a671a8f64d5634320ce8884889
python3 -B "$reader" "$w/out" "$w/verified" "$w/key" 123 "$controller" "$key"
cmp "$w/verified/Diagnostic-Hub-macos-arm64.zip" "$w/unsealed"
! python3 -B "$reader" "$w/out" "$w/refused" "$w/key" 124 "$controller" "$key"
cp -a "$w/out" "$w/tampered"
printf 'x' >> "$w/tampered/hub-mac-arm64-candidate.zip.gpg"
! python3 -B "$reader" "$w/tampered" "$w/refused" "$w/key" 123 "$controller" "$key"
test -z "$(ls -A "$w/refused")"
python3 - "$w/out/mac-custody-receipt.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]));assert r["releaseAcceptance"] is False and r["firstOpenVerified"] is False
assert r["runId"]=="123" and r["runAttempt"]==1 and r["arch"]=="arm64"
print("Synthetic custody round-trip preserved exact archive and refused release credit.")
PY
! python3 -B "$p" "$w/release" "$w/bad" "$w/public.gpg" FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF 123 1 c562e946d6dc29a671a8f64d5634320ce8884889
! python3 -B "$p" "$w/release" "$w/bad" "$w/public.gpg" "$key" 123 2 c562e946d6dc29a671a8f64d5634320ce8884889
gpg --homedir "$w/key" --batch --pinentry-mode loopback --passphrase '' --export-secret-keys "$key" > "$w/inert-private.gpg"
! python3 -B "$p" "$w/release" "$w/bad" "$w/inert-private.gpg" "$key" 123 1 c562e946d6dc29a671a8f64d5634320ce8884889
test -z "$(ls -A "$w/bad")"
printf 'mismatch\n' >> "$w/release/Diagnostic-Hub-macos-arm64.zip.sha256"
! python3 -B "$p" "$w/release" "$w/bad" "$w/public.gpg" "$key" 123 1 c562e946d6dc29a671a8f64d5634320ce8884889
test -z "$(ls -A "$w/bad")"
