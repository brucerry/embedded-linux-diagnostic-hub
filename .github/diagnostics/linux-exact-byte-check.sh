#!/usr/bin/env bash
set -euo pipefail
test "$#" = 1
cd -- "$1"
for p in Diagnostic-Hub-linux-x64.AppImage Diagnostic-Hub-linux-x64.tar.gz linux-unpacked/resources/app.asar; do
    test -f "$p" && test ! -L "$p"
done
sha256sum --check --strict <<'HASHES'
ab084f6c256110b04b672dde696e9a44e0a36d6a04d4a6bb8517092434231185  Diagnostic-Hub-linux-x64.AppImage
a35f06290c63c2d197ebe7d1caa4f97891d4a3923a72434df5fbd2f98a1936a2  Diagnostic-Hub-linux-x64.tar.gz
cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b  linux-unpacked/resources/app.asar
HASHES
