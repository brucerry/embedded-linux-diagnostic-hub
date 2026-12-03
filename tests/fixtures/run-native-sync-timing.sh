#!/usr/bin/env bash
set -euo pipefail
umask 077
root="$(mktemp -d "$HOME/.hub-native-sync.XXXXXXXX")"
mkdir "$root/profile" "$root/tmp"
export HUB_SYNC_PROFILE="$root/profile" TMPDIR="$root/tmp"
trap 'rm -rf -- "$root"' EXIT
printf 'Measured profile storage: '
findmnt --noheadings --output SOURCE,FSTYPE --target "$HUB_SYNC_PROFILE"
timeout --kill-after=10s 75s strace -ff -yy -T -e trace=fsync,fdatasync \
  -o "$root/syscalls.txt" ./node_modules/.bin/tsx tests/fixtures/native-sync-timing.ts > "$root/component.json"
python3 - "$root" <<'PY'
import json, pathlib, re, statistics, sys
root = pathlib.Path(sys.argv[1])
result = json.loads((root / "component.json").read_text())
if (result["bytes"], result["frames"], result["appendCalls"], result["releaseAcceptance"]) != (1048576, 64, 22, False):
    raise SystemExit("Unexpected workload or release status")
samples = {"journal": [], "metadata": []}
traces = sorted(root.glob("syscalls.txt.*"))
if not traces:
    raise SystemExit("No per-thread trace files")
for line in (line for trace in traces for line in trace.read_text().splitlines()):
    if not re.search(re.escape(str(root / "profile" / "captures-v1")) + r"/(?:.pending-)?[a-f0-9-]{36}/", line):
        continue
    match = re.search(r"(/raw\.jsonl|/meta-[a-f0-9-]+\.tmp)>\)\s+=\s+(\S+)\s+<([\d.]+)>$", line)
    if match:
        if match[2] != "0":
            raise SystemExit("Observed failed sync")
        samples["journal" if match[1] == "/raw.jsonl" else "metadata"].append(float(match[3]) * 1000)
for family, values in samples.items():
    if len(values) != 24:
        raise SystemExit(f"Unexpected sync coverage for {family}: {len(values)}")
    result[family] = {"count": len(values), "medianMs": statistics.median(values), "sumMs": sum(values)}
print(json.dumps(result, sort_keys=True))
PY
