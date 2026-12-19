#!/usr/bin/env bash
set -euo pipefail
test "$#" -gt 0
physical_tmp=$(cd /tmp && pwd -P)
unit_tmp=$(mktemp -d "$physical_tmp/hbu.XXXXXXXX")
case "$unit_tmp" in "$physical_tmp"/hbu.*) ;; *) exit 1 ;; esac
test -d "$unit_tmp" && test ! -L "$unit_tmp"
trap 'rm -rf -- "$unit_tmp"' EXIT
export TMPDIR="$unit_tmp"
node -e 'const f=require("node:fs"),o=require("node:os"); const p=o.tmpdir(); if(p!==f.realpathSync(p)||Buffer.byteLength(p)>60||f.statSync(p).mode&0o077) process.exit(1);'
"$@"
