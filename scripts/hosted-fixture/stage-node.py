"""Extract only the standalone Node executable from the previously checked SDK."""
import hashlib
import os
from pathlib import Path
import sys
import tarfile
assert len(sys.argv) == 2
root = Path(sys.argv[1]).resolve(strict=True)
assert root.name == "helper-only" and root.parent == Path(os.environ["RUNNER_TEMP"]).resolve()
assert root.stat().st_uid == os.getuid() and root.stat().st_mode & 0o777 == 0o700
archive = root / "node.tar.gz"
raw = archive.read_bytes()
assert len(raw) == 58256361
assert hashlib.sha256(raw).hexdigest() == "28ea0a438de9a13bd7891fd758eee6c7819ee8af5442dfd8d45bd65e56d4228c"
with tarfile.open(archive, "r:gz") as bundle:
    name = "node-v24.22.0-linux-x64/bin/node"
    matches = [entry for entry in bundle.getmembers() if entry.name == name]
    assert len(matches) == 1 and matches[0].isfile() and 0 < matches[0].size <= 150_000_000
    exe = bundle.extractfile(matches[0]).read()
assert len(exe) == matches[0].size and exe[:6] == b"\x7fELF\x02\x01" and exe[18:20] == b"\x3e\0"
with (root / "fixture-node").open("xb") as out:
    out.write(exe)
(root / "fixture-node").chmod(0o500)
