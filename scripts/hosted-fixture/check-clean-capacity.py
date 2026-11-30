"""Read-only capacity check using the frozen installer's staging reserve."""
import json
import os
from pathlib import Path
import re
import stat
import sys

COUNT = 92
MAX_BYTES = 4 * 1024**2
MAX_PAYLOAD = 1024**4


def required_free(rows):
    assert type(rows) is list and len(rows) == COUNT
    sizes = []
    seen = set()
    for row in rows:
        assert type(row) is dict and row.keys() == {"kind", "path", "bytes", "sha256"}
        path = row["path"]
        assert row["kind"] == "file" and type(path) is str and path.startswith("app/")
        assert all(part not in ("", ".", "..") for part in path.split("/")) and path not in seen
        assert re.fullmatch(r"[0-9a-f]{64}", row["sha256"])
        n = row["bytes"]
        assert type(n) is int and 0 <= n <= MAX_PAYLOAD
        sizes.append(n)
        seen.add(path)
    payload = sum(sizes)
    assert 0 < payload <= MAX_PAYLOAD
    return 3 * payload + 64 * 1024**2


def decide(rows, caps):
    assert type(caps.f_bavail) is int and 0 <= caps.f_bavail
    assert type(caps.f_bsize) is int and 0 < caps.f_bsize == caps.f_frsize
    return caps.f_bavail * caps.f_bsize, required_free(rows)


if __name__ == "__main__":
    base = Path("/work")
    case = base / "pty-home/case"
    uid = os.getuid()
    assert uid == os.geteuid() == 65532
    directory = base.lstat()
    assert stat.S_ISDIR(directory.st_mode) and directory.st_uid == uid
    assert stat.S_IMODE(directory.st_mode) == 0o700
    assert not (case/"installed").exists() and not (case/"installed").is_symlink()
    source = case/"envelope-a/diagnostic-hub-setup-payload.json"
    with source.open("rb") as f:
        raw = f.read(MAX_BYTES+1)
    assert 0 < len(raw) <= MAX_BYTES
    manifest = json.loads(raw)
    assert manifest["sourceCommit"] == "8078fb5f83b4d87c70e9806b1f90881a5c26da05"
    assert manifest["version"] == "0.6.0-qualification.0" and manifest["layout"] == "linux-folder"
    available, minimum = decide(manifest["files"], os.statvfs(case))
    print(json.dumps({"freeBytesAfterStaging":available,"requiredFreeBytes":minimum,"installerRan":False}))
    raise SystemExit(0 if available >= minimum else 42)
