"""Create one fixed install request under a newly owned disposable HOME."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

assert len(sys.argv) == 2
root = Path(sys.argv[1]).resolve(strict=True)
assert root == Path(os.environ["RUNNER_TEMP"]).resolve() / "helper-only"
uid = os.getuid()
assert uid == os.geteuid() and uid > 0
cursor = root
while True:
    st = cursor.lstat()
    assert stat.S_ISDIR(st.st_mode) and st.st_uid in (0, uid) and not st.st_mode & 0o7022
    assert 0 < st.st_ino <= 9007199254740991
    assert cursor.resolve() == cursor
    if cursor == cursor.parent:
        break
    cursor = cursor.parent
assert root.stat().st_uid == uid and stat.S_IMODE(root.stat().st_mode) == 0o700
proc = Path("/proc").lstat()
assert stat.S_ISDIR(proc.st_mode) and proc.st_uid in (0, uid) and not proc.st_mode & 0o7022
assert 0 < proc.st_ino <= 9007199254740991 and 0 <= proc.st_dev <= 9007199254740991
receipt = json.loads((root / "fixture-receipt.json").read_bytes())
assert receipt["kind"] == "runner-local-diagnostic-envelope" and receipt["fileCount"] == 92
assert receipt["installerRan"] is False and receipt["qualification"] is False
src = "8078fb5f83b4d87c70e9806b1f90881a5c26da05"
assert receipt["sourceCommit"] == src
fixture = root / "checked-envelope"
assert hashlib.sha256((fixture / "diagnostic-hub-setup-payload.json").read_bytes()).hexdigest() == receipt["descriptorSha256"]
helper = fixture / "app/resources/diagnostic_hub_rename_noreplace.node"
assert hashlib.sha256(helper.read_bytes()).hexdigest() == receipt["helperSha256"]
assert re.fullmatch(r"[0-9a-f]{64}", receipt["helperSha256"])
assert (root / "helper-build.sha256").read_text("ascii") == receipt["helperSha256"] + "\n"
companion = root / "installer-stage/source/scripts/linux-owned-installation-pty.py"
assert hashlib.sha256(companion.read_bytes()).hexdigest() == "905e047c66bdb7367205c610a0e43fd3e90b5ea4fa03d9256c3c889e36971a2a"
home = root / "pty-home"
home.mkdir(mode=0o700)
case = home / "case"
case.mkdir(mode=0o700)
assert len(str(case)) <= 220
for rel in ("config", "data", "operations", "operations/install"):
    (case / rel).mkdir(mode=0o700)
envelope = case / "envelope-a"
fixture.rename(envelope)  # Destination is inside a freshly created private directory.
request = {"schema":1, "operation":"install", "version":"0.6.0-qualification.0",
           "fixtureRoot":str(case), "envelope":str(envelope), "target":str(case / "installed"),
           "appData":str(case / "config"), "dataHome":str(case / "data"), "sourceCommit":src, "uid":uid}
raw = (json.dumps(request, sort_keys=True) + "\n").encode()
operation = case / "operations/install"
for name, data in (("request.json", raw), ("request.sha256", (hashlib.sha256(raw).hexdigest()+"\n").encode())):
    with (operation / name).open("xb") as out:
        out.write(data)
print("Pinned fixed first-install request prepared; no installer was run.")
