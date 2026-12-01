#!/bin/bash
set -euo pipefail
umask 077
test "$#" -eq 3
here=$(CDPATH= cd -P -- "${BASH_SOURCE[0]%/*}" && pwd -P)
inputs=$(realpath -e -- "$1")
recipe=$(realpath -e -- "$2")
out=$(realpath -e -- "$3")
test -d "$out" && test ! -L "$3" && test "$(stat -c %u -- "$out")" = "$(id -u)"
test -z "$(find "$out" -mindepth 1 -maxdepth 1 -print -quit)"
/usr/bin/python3 -IB "$here/check-inputs.py" "$inputs" "$recipe"
mkdir -m0700 "$out/root" "$out/work"
tar --no-same-owner -xzf "$inputs/rootfs.tar.gz" -C "$out/root"
mkdir -p "$out/root/"{work,inputs,pins}
python3 -IB - "$here/runtime-pin.json" "$recipe" "$out/work" <<'PY'
import json, shutil, sys
from pathlib import Path
manifest, recipe, work = map(Path, sys.argv[1:])
for rel in json.loads(manifest.read_bytes())['source']:
    dest=work/rel
    dest.parent.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(recipe/rel,dest)
PY
timeout 300 /usr/bin/bwrap --unshare-user --uid 0 --gid 0 --unshare-net --unshare-pid --unshare-ipc --die-with-parent \
  --clearenv --bind "$out/root" / --proc /proc --dev /dev --tmpfs /tmp --bind "$out/work" /work \
  --ro-bind "$inputs/pins" /pins --ro-bind "$inputs/offline-inputs-2" /inputs \
  --setenv PATH /bin:/usr/bin:/sbin:/usr/sbin --setenv HOME /root --chdir /work /bin/sh /work/build-driver.sh
/usr/bin/python3 -IB - "$here/runtime-pin.json" "$out/work/out/runtime-x86_64" <<'PY'
import hashlib, json, sys
from pathlib import Path
manifest, runtime = map(Path, sys.argv[1:])
assert runtime.resolve(strict=True)==runtime and runtime.is_file() and not runtime.is_symlink()
data=runtime.read_bytes()
expected=json.loads(manifest.read_bytes())['output']
assert len(data)==expected['bytes'] and hashlib.sha256(data).hexdigest()==expected['sha256']
assert data[:6]==b'\x7fELF\x02\x01' and data[8:11]==b'AI\x02' and data[18:20]==b'\x3e\x00'
print(json.dumps(expected,sort_keys=True))
PY
