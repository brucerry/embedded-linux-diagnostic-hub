#!/bin/bash
set -euo pipefail
umask 077
test "$#" -eq 4
here=$(CDPATH= cd -P -- "${BASH_SOURCE[0]%/*}" && pwd -P)
project=$(git -C "$here" rev-parse --show-toplevel)
image=$(realpath -e -- "$1")
archive=$(realpath -e -- "$2")
out=$(realpath -e -- "$3")
build_source=$(realpath -e -- "$4")
test -d "$out" && test ! -L "$3"
test -z "$(find "$out" -mindepth 1 -maxdepth 1 -print -quit)"
source=c7ce943cb42c423f360bcb1fb71e9d5ba259b5c8
tree=0ee64765dbc3a1c83816e701a4912587992075ed
test "$(git -C "$project" rev-parse "$source^{tree}")" = "$tree"
python3 -IB "$here/../linux-appimage-runtime-admission.py" "$image" > "$out/appimage-check.json"
python3 -IB - "$out/appimage-check.json" <<'PY'
import json,sys
a=json.load(open(sys.argv[1]))
assert a['sha256']=='20486ab2bdc09a40caf6cec3666bd7485e1f5548fa3c67e98071a3dfbb6fd50a'
PY
tar_hash=09e1b6acbcae1dcc1ea9b3290627502b8436e87834ae9816485d562e6350b2b9
printf '%s  %s\n' "$tar_hash" "$archive" | sha256sum -c -
mkdir -m0700 "$out/release"
img=Diagnostic-Hub-linux-x64.AppImage
tar=Diagnostic-Hub-linux-x64.tar.gz
install -m0500 "$image" "$out/release/$img"
install -m0400 "$archive" "$out/release/$tar"
git -C "$project" show "$source:package.json" > "$out/package.json"
manifest=$(git -C "$project" ls-tree -rz "$source" | sha256sum | awk '{print $1}')
python3 -IB - "$out" "$source" "$tree" "$manifest" <<'PY'
from pathlib import Path
import json,secrets,sys
out=Path(sys.argv[1]);version=json.loads((out/'package.json').read_text())['version']
assert version=='0.6.0'
source={'schema':1,'kind':'private-linux-build-source','repository':'brucerry/embedded-linux-diagnostic-hub',
        'version':version,'commit':sys.argv[2],'tree':sys.argv[3],'sourceManifestSHA256':sys.argv[4],'buildId':secrets.token_hex(16)}
(out/'source.json').write_text(json.dumps(source)+'\n')
PY
source_pin=$(sha256sum "$out/source.json" | awk '{print $1}')
(cd "$out"; env GITHUB_SHA="$source" node "$project/scripts/record-linux-build.mjs" --mode=private-build --source-record=source.json --source-record-sha256="$source_pin")
# The reusable checksum script imports semver from the verified build dependency tree,
# not from this workflow checkout (where no npm installation has taken place).
for module in scripts/checksums.mjs scripts/lib/release-assets.mjs; do
  git -C "$project" show "$source:$module" | cmp - "$build_source/$module"
done
node "$build_source/scripts/checksums.mjs" "$out/release"
(cd "$out/release"; sha256sum -c "$img.sha256" "$tar.sha256")
python3 -IB - "$out/release" "$source" "$tree" "$tar_hash" <<'PY'
from pathlib import Path
import json,sys
p=Path(sys.argv[1])
app='Diagnostic-Hub-linux-x64.AppImage';tar='Diagnostic-Hub-linux-x64.tar.gz'
assert {q.name for q in p.iterdir()}=={app,tar,app+'.sha256',tar+'.sha256','linux-build-info.json'}
j=json.loads((p/'linux-build-info.json').read_bytes())
assert j['kind']=='private-linux-build' and j['version']=='0.6.0' and j['commit']==sys.argv[2] and j['sourceTree']==sys.argv[3]
assert j['assets']=={app:'20486ab2bdc09a40caf6cec3666bd7485e1f5548fa3c67e98071a3dfbb6fd50a',tar:sys.argv[4]}
assert j['validation']=={'status':'unperformed','resultSHA256':None}
print('Private staging verified: expected filenames, sidecars, source and artifact bindings. Nothing uploaded.')
PY
