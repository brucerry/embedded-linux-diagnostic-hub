"""Stage an already verified synthetic envelope for same-job, local-only transfer."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import sys
import tarfile

assert len(sys.argv) in (4, 6)
root, probe, cancel = (Path(x).resolve(strict=True) for x in sys.argv[1:4])
apply = tuple(Path(x).resolve(strict=True) for x in sys.argv[4:])
assert root == Path(os.environ["RUNNER_TEMP"]).resolve() / "helper-only"
source = root / "checked-envelope"
assert source.is_dir() and not source.is_symlink()
assert probe.name == "preprompt.cjs" and cancel.name == "cancel-probe.py"
receipt = json.loads((root/"fixture-receipt.json").read_bytes())
assert receipt["installerRan"] is False and receipt["qualification"] is False
assert receipt["fileCount"] == 92
assert receipt["sourceCommit"] == "8078fb5f83b4d87c70e9806b1f90881a5c26da05"
d = source / "diagnostic-hub-setup-payload.json"
descriptor = d.read_bytes()
assert len(descriptor) < 4 * 1024 * 1024
assert hashlib.sha256(descriptor).hexdigest() == receipt["descriptorSha256"]
manifest = json.loads(descriptor)
paths = {row["path"]:row for row in manifest["files"]}
assert len(paths) == 92 and len(manifest["files"]) == 92
assert paths["app/resources/diagnostic_hub_rename_noreplace.node"]["sha256"] == receipt["helperSha256"]
assert receipt["helperSha256"] == (root/"helper-build.sha256").read_text("ascii").strip()
prefix = "pty-home/case/envelope-a/"
target = root/"container-review.tar"
seen = set()
sums = []

def digest(p):
    h=hashlib.sha256()
    with p.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

with target.open("xb") as archive_file, tarfile.open(fileobj=archive_file,mode="w",format=tarfile.USTAR_FORMAT) as bundle:
    def add_bytes(name, data):
        entry=tarfile.TarInfo(name)
        entry.size=len(data)
        entry.mode=0o600
        bundle.addfile(entry,io.BytesIO(data))
        sums.append(hashlib.sha256(data).hexdigest()+"  "+name)
    add_bytes(prefix+d.name,descriptor)
    for item in sorted(source.rglob("*")):
        name=item.relative_to(source).as_posix()
        assert all(re.fullmatch(r"[A-Za-z0-9_.@+~-]+", part) and part not in (".","..") for part in name.split("/"))
        s=item.lstat()
        assert s.st_uid==os.getuid() and not s.st_mode & 0o7022
        if stat.S_ISDIR(s.st_mode):
            continue
        assert stat.S_ISREG(s.st_mode) and s.st_nlink==1
        if name==d.name:
            continue
        row=paths[name]
        assert row["kind"]=="file" and row["bytes"]==s.st_size
        assert row["sha256"]==digest(item)
        entry=tarfile.TarInfo(prefix+name)
        entry.size=s.st_size
        entry.mode=stat.S_IMODE(s.st_mode)
        with item.open("rb") as stream:
            bundle.addfile(entry,stream)
        seen.add(name)
        sums.append(row["sha256"]+"  "+entry.name)
    assert seen==set(paths)
    code=probe.read_bytes()
    assert len(code)<16_384
    add_bytes("review-probe.cjs",code)
    control=cancel.read_bytes()
    assert 0<len(control)<65536
    add_bytes("cancel-probe.py",control)
    if apply:
        companion, checker = apply
        assert companion.name == "linux-owned-installation-pty.py" and checker.name == "check-install.py"
        exact_companion = companion.read_bytes()
        assert hashlib.sha256(exact_companion).hexdigest() == "905e047c66bdb7367205c610a0e43fd3e90b5ea4fa03d9256c3c889e36971a2a"
        acceptance = checker.read_bytes()
        assert 0 < len(acceptance) < 65536
        add_bytes("apply-probe.py",exact_companion)
        add_bytes("check-install.py",acceptance)
    add_bytes("transport.sha256",("\n".join(sums)+"\n").encode())
assert 230_000_000 < target.stat().st_size < 300_000_000
print("Exact 92-member envelope staged as a private stream; not uploaded.")
