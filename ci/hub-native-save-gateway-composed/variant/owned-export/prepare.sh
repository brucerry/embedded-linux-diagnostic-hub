#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 1 && $(id -u) -gt 0 ]]
v=$(realpath -- "$(dirname -- "${BASH_SOURCE[0]}")")
s=$(realpath -- "$1")
[[ $s = /*/source && -d $s/tests/fixtures && -f $s/package-lock.json ]]
(cd "$s"; sha256sum --status -c "$v/BASE_SHA256SUMS")
(cd "$v/source"; sha256sum --status -c "$v/OVERLAY_SHA256SUMS")
while read -r _ file; do
    [[ $file =~ ^(electron/|shared/|src/features/automation/capture/|native-export-ownership\.mjs) && $file != *..* ]]
    target=$s/$file
    [[ ! -L $target && $(realpath -m -- "$target") == "$target" ]]
    [[ -d $(dirname -- "$target") ]]
    if ! grep -Fq "  $file" "$v/BASE_SHA256SUMS"; then [[ ! -e $target ]]; fi
    cp -- "$v/source/$file" "$target"
done < "$v/OVERLAY_SHA256SUMS"
(cd "$s"; sha256sum --status -c "$v/OVERLAY_SHA256SUMS")
python3 - "$s" "$v/OVERLAY_SHA256SUMS" <<'PY'
from pathlib import Path
import sys
s=Path(sys.argv[1])
sums=dict((b,a) for a,b in (row.split() for row in Path(sys.argv[2]).read_text().splitlines()))
p=s/'tests/fixtures/memory-product-source-profile.ts'
body=p.read_text()
needle="    'electron/main.ts': 'b0dce4557c71fcbb11725f03b139730d92db31a8e94ed2b2f9b4f8422da5ccd4',"
assert body.count(needle)==1
patch='\n'.join(f"    '{name}': '{sums[name]}'," for name in ('electron/main.ts','electron/capture-host.ts','electron/capture-store.ts','shared/capture-query.ts','shared/capture-search.ts','shared/capture-store.ts'))
p.write_text(body.replace(needle,patch))
PY
printf 'Verified frozen base and separately pinned owned-export prototype overlay.\n'
