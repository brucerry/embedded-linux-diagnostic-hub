#!/bin/bash
set -euo pipefail
export LC_ALL=C LANG=C
[[ $# = 3 ]]
source_dir=$1
node=$2
work=$3
[[ $source_dir = /* && $node = /* && $work = /* && -d $work && ! -L $work && ! -e $work/out ]]
[[ $("$node" -v) = v24.22.3 ]]
[[ $(git -C "$source_dir" rev-parse HEAD) = 84eaa2f27949c3964950bea0f371b512aab75d91 ]]
[[ $(git -C "$source_dir" rev-parse 'HEAD^{tree}') = e7fc38f30ae099fb966899d8881c383d4e77393b ]]
[[ -z $(git -C "$source_dir" status --porcelain --untracked-files=no) ]]
umask 022
"$node" "$source_dir/scripts/build-linux-native.mjs" --output-dir "$work/out" > "$work/build.json"
f="$work/out/diagnostic_hub_rename_noreplace.node"
/usr/bin/python3 -IB - "$work/build.json" "$f" <<'PY'
import hashlib, json, re, subprocess, sys
from pathlib import Path
receipt,p=map(Path,sys.argv[1:])
r=json.loads(receipt.read_bytes())
frozen="33e73073dc3798e23cda7bb08fa8d0501db7c489aab31bffa05db2a6b5039034"
assert p.is_file() and not p.is_symlink() and 64<=p.stat().st_size<=2**20
def get(*args):
    return subprocess.check_output(args,timeout=5,text=True)
def label(text):
    assert len(text)<=300 and re.fullmatch(r"[A-Za-z0-9 +:.()_~/-]+",text)
    return text
digest=hashlib.sha256()
with p.open("rb") as f:
    for block in iter(lambda: f.read(65536), b""):
        digest.update(block)
h=digest.hexdigest()
assert r["sha256"]==h and r["bytes"]==p.stat().st_size
assert r["sourceSHA256"] and len(r["headerHashes"])==4 and r["napiVersion"]==8
cc=get("/usr/bin/cc","--version").splitlines()[0]
ld=get("/usr/bin/cc","-print-prog-name=ld").strip()
if ld=="ld": ld="/usr/bin/ld"
assert ld.startswith("/usr/bin/") and re.fullmatch(r"[A-Za-z0-9_/-]+",ld)
linker=get(ld,"--version").splitlines()[0]
comment=get("/usr/bin/readelf","-p",".comment",str(p))
notes=get("/usr/bin/readelf","-n",str(p))
ids=re.findall(r"Build ID: ([0-9a-f]{40})",notes)
assert len(ids)==1
stamp=[x.split("]",1)[1].strip() for x in comment.splitlines() if x.lstrip().startswith("[")]
assert 0<len(stamp)<=4
v=dict(cc=label(cc),ld=label(linker),producer=[label(x) for x in stamp],
       build_id=ids[0],frozen_bytes=(h==frozen),abi=r["abiVersion"],napi=r["napiVersion"])
print(json.dumps(v,sort_keys=True))
PY
