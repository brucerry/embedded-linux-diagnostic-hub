"""Independently verify the bounded diagnostic envelope without executing members."""
import hashlib
import json
from pathlib import Path
import stat
import sys

root = Path(sys.argv[1])
envelope = root / "checked-envelope"
receipt = json.loads((root / "fixture-receipt.json").read_bytes())
descriptor = envelope / "diagnostic-hub-setup-payload.json"
def digest(file):
    h = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()
assert receipt["kind"] == "runner-local-diagnostic-envelope"
assert receipt["installerRan"] is False and receipt["qualification"] is False
assert digest(descriptor) == receipt["descriptorSha256"]
data = json.loads(descriptor.read_bytes())
assert data["sourceCommit"] == receipt["sourceCommit"] == "8078fb5f83b4d87c70e9806b1f90881a5c26da05"
assert data["version"] == "0.6.0-qualification.0"
assert data["entryPoint"] == "app/diagnostic-hub" and data["layout"] == "linux-folder"
real = {}
for p in envelope.rglob("*"):
    pos = p.relative_to(envelope).as_posix()
    st = p.lstat()
    assert not st.st_mode & 0o7022
    if not stat.S_ISDIR(st.st_mode):
        assert stat.S_ISREG(st.st_mode) and st.st_nlink == 1
        real[pos] = st.st_size
assert real.pop(descriptor.name) == descriptor.stat().st_size
files = {f["path"]: f for f in data["files"]}
assert len(real) == len(files) == len(data["files"]) == receipt["fileCount"] == 92
assert real.keys() == files.keys()
for p, size in real.items():
    info = files[p]
    assert info["kind"] == "file" and info["bytes"] == size and info["sha256"] == digest(envelope / p)
assert files["app/resources/diagnostic_hub_rename_noreplace.node"]["sha256"] == receipt["helperSha256"]
assert receipt["helperSha256"] == (root / "helper-build.sha256").read_text().strip()
assert receipt["helperSha256"] == json.loads((root / "helper-abi.json").read_bytes())["sha256"]
print("Independent readback verified all 92 diagnostic members and exact helper provenance. No installer executed.")
