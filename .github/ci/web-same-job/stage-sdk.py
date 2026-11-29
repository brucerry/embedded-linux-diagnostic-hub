import hashlib
from pathlib import Path
import shutil
import sys
import tarfile

archive, out = map(Path, sys.argv[1:])
if archive.stat().st_size != 3123044 or hashlib.sha256(archive.read_bytes()).hexdigest() != "208593d4e1bcd8f8fe5f869cad1cc332dc7f1d70dc1d58c102dc3ac36e30f26c":
    raise ValueError("wrong isolated SDK input")
with tarfile.open(archive, "r:gz") as tar:
    rows = tar.getmembers()
    if len(rows) != 114 or sum(r.size for r in rows) > 40*1024**2:
        raise ValueError("wrong SDK archive census")
    known = {}
    for row in rows:
        parts = tuple(row.name.rstrip("/").split("/"))
        if parts[0] != "package" or any(p in ("", ".", "..") for p in parts) or "\\" in row.name:
            raise ValueError("untrusted SDK member path")
        if parts in known or not (row.isfile() or row.isdir()):
            raise ValueError("untrusted SDK member type")
        known[parts] = row.isdir()
    if any(not known.get(p[:i], True) for p in known for i in range(1,len(p))):
        raise ValueError("SDK path prefix conflict")
    out.mkdir(mode=0o700)
    for row in rows:
        target = out.joinpath(*row.name.split("/")[1:])
        if row.isdir():
            target.mkdir(mode=0o700, parents=True, exist_ok=True)
        else:
            target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with tar.extractfile(row) as source, target.open("xb") as sink:
                shutil.copyfileobj(source,sink)
            target.chmod(0o400)
print("verified_sdk_only_without_install_or_lifecycle")
