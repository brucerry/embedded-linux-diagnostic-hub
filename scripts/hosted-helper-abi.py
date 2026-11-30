"""Record ABI needs for the exact same-job helper, without loading it."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

assert len(sys.argv) == 2
root = Path(sys.argv[1]).resolve(strict=True)
assert root.parent == Path(os.environ["RUNNER_TEMP"]).resolve() and root.name == "helper-only"
assert root.stat().st_uid == os.getuid() and stat.S_IMODE(root.stat().st_mode) == 0o700
path = root / "diagnostic_hub_rename_noreplace.node"
record = (root / "helper-build.sha256").read_text(encoding="ascii")
assert re.fullmatch(r"[0-9a-f]{64}\n", record)
expected = record.strip()
def attrs(s):
    return s.st_dev, s.st_ino, s.st_mode, s.st_size, s.st_mtime_ns, s.st_ctime_ns
with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as helper:
    fd = helper.fileno()
    original = os.fstat(fd)
    assert stat.S_ISREG(original.st_mode) and original.st_uid == os.getuid() and original.st_nlink == 1
    assert 64 <= original.st_size <= 1024 * 1024
    def verify():
        helper.seek(0)
        raw = helper.read(1024 * 1024 + 1)
        assert attrs(original) == attrs(os.fstat(fd)) == attrs(path.lstat())
        assert len(raw) == original.st_size and hashlib.sha256(raw).hexdigest() == expected
    def readelf(flag):
        return subprocess.check_output(["/usr/bin/readelf", flag, "--wide", f"/proc/self/fd/{fd}"],
            pass_fds=(fd,), env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
            stdin=subprocess.DEVNULL, text=True, timeout=5)
    verify()
    dynamic = readelf("--dynamic")
    versions = readelf("--version-info")
    verify()
needed = re.findall(r"\(NEEDED\).*?\[([^\]]+)\]", dynamic)
assert needed == ["libc.so.6"] and not re.search(r"\((?:RPATH|RUNPATH)\)", dynamic)
version_needs = versions.split("Version needs section ", 1)[1]
assert re.findall(r"\bFile: (\S+)", version_needs) == needed
names = re.findall(r"\bName: (\S+)", version_needs)
assert names and all(re.fullmatch(r"GLIBC_[0-9]+(?:\.[0-9]+){1,2}", name) for name in names)
key = lambda name: tuple(map(int, name.removeprefix("GLIBC_").split(".")))
receipt = {"kind": "native-helper-elf-abi", "sha256": expected, "needed": needed,
           "versionNeeds": sorted(set(names), key=key), "highestGlibcNeed": max(names, key=key),
           "olderHostCompatibilityTested": False}
with (root / "helper-abi.json").open("x", encoding="ascii") as f:
    f.write(json.dumps(receipt, sort_keys=True) + "\n")
print(json.dumps(receipt, sort_keys=True))
