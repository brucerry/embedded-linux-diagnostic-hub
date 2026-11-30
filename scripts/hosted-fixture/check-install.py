"""Read back only the expected disposable installation and no-launch records."""
import hashlib
import json
import os
from pathlib import Path
import stat
import sys

root = Path(sys.argv[1])
case = root / "pty-home/case"
op = case / "operations/install"
installed = case / "installed"
envelope = case / "envelope-a"

def digest(file):
    h = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

pty = json.loads((op / "pty-result.json").read_bytes())
assert pty["operation"] == "install" and pty["helperExit"] == 0
assert all(pty[key] is True for key in ("waitpidObserved", "ptyEOF", "consentSent", "noSignals"))
assert digest(op / "pty-original.bin") == pty["transcriptSHA256"]
assert (op / "pty-original.bin").stat().st_size == pty["transcriptBytes"]
assert digest(envelope / "app/diagnostic-hub") == pty["executableDiskSHA256"]
assert digest(envelope / "app/resources/linux-setup-install.cjs") == pty["entryDiskSHA256"]
expected = json.loads((envelope / "diagnostic-hub-setup-payload.json").read_bytes())
manifest = installed / ".diagnostic-hub-release.json"
record = json.loads((installed / ".diagnostic-hub-installation.json").read_bytes())
owner = json.loads((installed / ".diagnostic-hub-ownership.json").read_bytes())
assert expected == json.loads(manifest.read_bytes())
assert record["profile"] == "dedicated" and record["manifestSHA256"] == digest(manifest)
assert owner["root"] == str(installed) and owner["installationId"] == record["installationId"]
assert owner["integrations"] == [] and owner["options"] == {"desktop":False,"launch":False,"startMenu":False}
observed = set()
for p in installed.rglob("*"):
    st = p.lstat()
    assert st.st_uid == os.getuid() and not st.st_mode & 0o7022
    if stat.S_ISDIR(st.st_mode):
        assert stat.S_IMODE(st.st_mode) == 0o700
    else:
        assert stat.S_ISREG(st.st_mode) and st.st_nlink == 1
        observed.add(p.relative_to(installed).as_posix())
expected_names = {row["path"] for row in expected["files"]}
assert len(expected_names) == 92
assert observed == expected_names | {".diagnostic-hub-release.json", ".diagnostic-hub-installation.json", ".diagnostic-hub-ownership.json"}
for f in expected["files"]:
    src, dest = envelope / f["path"], installed / f["path"]
    assert dest.stat().st_size == f["bytes"] and digest(dest) == f["sha256"]
    assert stat.S_IMODE(dest.stat().st_mode) == stat.S_IMODE(src.stat().st_mode)
key = hashlib.sha256(str(installed).encode()).hexdigest()[:20]
journal = json.loads((case / (".DiagnosticHub-maintenance-" + key) / "journal.json").read_bytes())
assert journal["root"] == str(installed) and journal["uid"] == os.getuid()
assert journal["phase"] == "candidate-active" and journal["previousSHA256"] is None
assert journal["installationId"] == record["installationId"]
assert not list((case / "data").iterdir())
print("Owned first install committed all 92 files, exited cleanly, and recorded no menu or launch options. No boot or release qualification.")
