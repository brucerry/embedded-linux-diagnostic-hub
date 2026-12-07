#!/usr/bin/env bash
set -euo pipefail
umask 077
p=${1:?expected an empty isolated directory}
test -d "$p" && test -z "$(ls -A "$p")"
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 \
  -subj '/CN=Hub loopback CI root' -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
  -addext 'keyUsage=critical,keyCertSign,cRLSign' -keyout "$p/ca.key" -out "$p/ca.pem"
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=Hub loopback CI' \
  -keyout "$p/server.key" -out "$p/server.csr"
printf '%s\n' 'basicConstraints=critical,CA:FALSE' 'keyUsage=critical,digitalSignature,keyEncipherment' \
 'extendedKeyUsage=serverAuth' 'subjectAltName=IP:127.0.0.1' > "$p/server.ext"
openssl x509 -req -in "$p/server.csr" -CA "$p/ca.pem" -CAkey "$p/ca.key" -CAcreateserial \
 -days 1 -sha256 -extfile "$p/server.ext" -out "$p/server.pem"
openssl verify -CAfile "$p/ca.pem" -purpose sslserver -verify_ip 127.0.0.1 "$p/server.pem"
mkdir -p "$p/untrusted" "$p/trusted/.local/share/pki/nssdb"
db="sql:$p/trusted/.local/share/pki/nssdb"
certutil -N --empty-password -d "$db"
certutil -A -t 'C,,' -n 'Hub isolated test root' -i "$p/ca.pem" -d "$db"
certutil -L -n 'Hub isolated test root' -a -d "$db" | openssl x509 -outform DER | cmp - <(openssl x509 -in "$p/ca.pem" -outform DER)
rm -- "$p/ca.key" "$p/server.csr" "$p/server.ext" "$p/ca.srl"
