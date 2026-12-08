"""Classify a verified archive comparison without emitting paths or hashes."""
import hashlib
import json
import re
import sys
from pathlib import Path

BASELINE_SHA = "f148e9a21126e72d31b877571b5b559a84c0e28d91b9d701463fa4099c0d4abb"
ROOT = "Diagnostic-Hub-linux-x64"
FIELDS = {"archiveSha256", "sameOuterBytes", "samePayload",
          "differentMembers", "installationAttempted", "differenceKinds"}

def classify(report, baseline):
    if type(report) is not dict or set(report) != FIELDS:
        raise ValueError("invalid comparison fields")
    if not isinstance(report["archiveSha256"], str) or not re.fullmatch(
            r"[a-f0-9]{64}", report["archiveSha256"]):
        raise ValueError("invalid archive digest")
    changed = report["differentMembers"]
    outer, payload = report["sameOuterBytes"], report["samePayload"]
    if (type(outer) is not bool or type(payload) is not bool
            or report["installationAttempted"] is not False
            or type(changed) is not list or len(changed) > len(baseline["members"])
            or any(type(p) is not str or p not in baseline["members"] for p in changed)
            or changed != sorted(set(changed))
            or payload != (not changed)
            or outer != (report["archiveSha256"] == baseline["archiveSha256"])
            or (outer and not payload)):
        raise ValueError("inconsistent or out-of-scope comparison")
    flags = dict(app=False, installer=False, native_helper=False, electron_or_layout=False)
    for member in changed:
        rel = member.removeprefix(ROOT + "/")
        if rel == "resources/app.asar":
            flags["app"] = True
        elif rel == "AppRun" or rel.startswith(("resources/linux-setup-", "resources/linux-installed-")):
            flags["installer"] = True
        elif rel == "resources/diagnostic_hub_rename_noreplace.node":
            flags["native_helper"] = True
        else:
            flags["electron_or_layout"] = True
    kinds=report["differenceKinds"]
    known={"missing", "type", "mode", "content"}
    if (type(kinds) is not dict or set(kinds)!=set(changed)
        or any(type(v) is not list or not v or
               any(type(k) is not str or k not in known for k in v) or
               v!=sorted(set(v)) or ("missing" in v and len(v)!=1)
               or ("type" in v and "content" in v) for v in kinds.values())):
        raise ValueError("invalid change kinds")
    for key in sorted(known):
        flags[key]=any(key in k for k in kinds.values())
    return flags

if __name__ == "__main__":
    receipt, pinned = (Path(p).read_bytes() for p in sys.argv[1:])
    if len(receipt) > 24576 or len(pinned) > 65536 or hashlib.sha256(pinned).hexdigest() != BASELINE_SHA:
        raise SystemExit("receipt/baseline admission failed")
    for key, value in classify(json.loads(receipt), json.loads(pinned)).items():
        print(f"{key}={str(value).lower()}")
