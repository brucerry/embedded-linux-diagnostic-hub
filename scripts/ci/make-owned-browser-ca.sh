#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$#" = 1
out=$1
test -d "$out" && test ! -L "$out"
test -z "$(find "$out" -mindepth 1 -maxdepth 1 -print -quit)"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=Hub-Controlled-Test-Root \
  -addext basicConstraints=critical,CA:TRUE,pathlen:0 \
  -addext keyUsage=critical,keyCertSign,cRLSign \
  -keyout "$out/root.key" -out "$out/root.pem" 2>"$out/openssl.log"
openssl req -newkey rsa:2048 -nodes -subj /CN=127.0.0.1 -keyout "$out/gateway.key" -out "$out/gateway.csr" 2>>"$out/openssl.log"
cat > "$out/ext" <<'CERT'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:127.0.0.1,DNS:localhost
CERT
openssl x509 -req -in "$out/gateway.csr" -CA "$out/root.pem" -CAkey "$out/root.key" -CAcreateserial \
  -days 1 -out "$out/gateway.pem" -extfile "$out/ext" 2>>"$out/openssl.log"
openssl verify -purpose sslserver -verify_ip 127.0.0.1 -CAfile "$out/root.pem" "$out/gateway.pem"
