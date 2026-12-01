"""Measure native installer prerequisites, without using any app or release artifacts."""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import stat
import time

proc = Path("/proc")
home = Path(os.environ["HOME"])
uid = os.getuid()
assert platform.system() == "Linux" and platform.machine() == "x86_64"
assert uid == os.geteuid() == 21394 and home.stat().st_uid == uid
assert home.resolve() == home and stat.S_IMODE(home.stat().st_mode) == 0o700
assert proc.stat().st_uid == 0 and not (proc.stat().st_mode & 0o022)

def pids():
    return sorted(p for p in os.listdir(proc) if p.isdecimal() and p[0] != "0")

def identity(pid):
    text = (proc / pid / "stat").read_text()
    fields = text.rsplit(") ", 1)[1].split()
    return fields[0], fields[19]

def sample():
    before = pids()
    assert len(before) <= 4096
    own = 0
    for pid in before:
        try:
            parent = (proc / pid).stat()
            if parent.st_uid != uid:
                continue
            first = identity(pid)
            if first[0] == "Z":
                continue
            file = os.readlink(proc / pid / "exe")
            if not file.startswith("/") or ".." in Path(file).parts or file.endswith(" (deleted)"):
                return False
            if identity(pid)[1] != first[1] or (proc / pid).stat().st_ino != parent.st_ino:
                return False
            own += 1
        except (FileNotFoundError, PermissionError):
            return False
    return own >= 1 and pids() == before

assert all(sample() for _ in range(4)), "procfs is not stable and inspectable"
fs = os.statvfs(home)
available = fs.f_bavail * fs.f_frsize
assert available >= 3 * 1024**3
fixture = home / "inert-bytes"
size = 354 * 1024**2
block = b"\0" * 1024**2
start = time.monotonic()
with fixture.open("xb") as f:
    left = size
    while left:
        chunk = block[: min(len(block), left)]
        f.write(chunk)
        left -= len(chunk)
    f.flush()
    os.fsync(f.fileno())
pins = []
for _ in range(4):
    digest = hashlib.sha256()
    with fixture.open("rb") as f:
        for chunk in iter(lambda: f.read(1024**2), b""):
            digest.update(chunk)
    pins.append(digest.hexdigest())
assert len(set(pins)) == 1 and fixture.stat().st_size == size
elapsed = time.monotonic() - start
assert elapsed < 25, "Native runner preflight too slow"
fixture.unlink()
print(json.dumps({"rootOwnedProcfs": True, "stableProcfsSamples": 4, "freeBytes": available,
                  "writePlusFourHashPassSeconds": round(elapsed, 3), "noHubBinary": True,
                  "installerExecuted": False, "releaseAcceptance": False}))
