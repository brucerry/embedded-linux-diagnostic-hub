"""Verify same-job private ZIP members against the full frozen build inventory."""
import hashlib
import json
from pathlib import Path
import stat
import sys
import zipfile

work, startup_path = map(Path, sys.argv[1:3])
source_commit = sys.argv[3] if len(sys.argv) == 4 else "8078fb5f83b4d87c70e9806b1f90881a5c26da05"
work = work.resolve(strict=True)
archive = work / "candidate/release/Diagnostic-Hub-Web-0.6.0.zip"
assert archive.is_file() and not archive.is_symlink() and 0 < archive.stat().st_size <= 32 * 1024**2
digest = lambda b: hashlib.sha256(b).hexdigest()
archive_sha = digest(archive.read_bytes())
full = json.loads((work / "inventory.json").read_text())
expected = {p["path"]: p for p in full}
startup = json.loads(startup_path.read_text())
assert len(startup) == 16 and len({p["path"] for p in startup}) == 16
assert all(expected.get(p["path"]) == p for p in startup)
members = work / "members"
members.mkdir(mode=0o700)
with zipfile.ZipFile(archive) as z:
    rows = z.infolist()
    assert len(rows) == len(expected) == len(full) <= 100
    assert set(expected) == {row.filename for row in rows}
    for row in rows:
        p = expected[row.filename]
        assert not row.is_dir() and not stat.S_ISLNK(row.external_attr >> 16)
        assert row.file_size == p["bytes"] < 8 * 1024**2
        assert not (row.flag_bits & 1)
        data = z.read(row)
        assert len(data) == p["bytes"] and digest(data) == p["sha256"]
        if p in startup:
            target = members / row.filename
            target.parent.mkdir(exist_ok=True)
            with target.open("xb") as f:
                f.write(data)
            target.chmod(0o400)
side = work / "web.zip.sha256"
side.write_text(f"{archive_sha}  {archive.name}\n", encoding="ascii")
result = {"kind": "mac_same_job_web_zip_review", "sourceCommit": source_commit,
          "archiveSHA256": archive_sha, "archiveBytes": archive.stat().st_size,
          "checksumSHA256": digest(side.read_bytes()), "inventorySHA256": digest((work / "inventory.json").read_bytes()),
          "files": startup, "releaseAcceptance": False}
record = work / "selected.json"
record.write_text(json.dumps(result, sort_keys=True) + "\n", encoding="ascii")
record.chmod(0o400)
