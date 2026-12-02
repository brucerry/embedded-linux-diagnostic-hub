"""Stage only the independently pinned Chrome-for-Testing archive."""
import hashlib
import os
from pathlib import Path
import shutil
import stat
import sys
import zipfile

NAME = "chrome-headless-shell-linux64"
ZIP_SHA = "a9da028861a0cf789ff25c2fed45f5f1aaf969ed9247835b6a7821a4f7af9d1d"
EXE_SHA = "ded93a9c9a53a1ae040f08124badcca95c938e9d5015ff340c3b5538c41bf39e"

def need(condition, message):
    if not condition:
        raise ValueError(message)

def digest(stream):
    h = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024*1024), b""):
        h.update(chunk)
    return h.hexdigest()

def layout(rows):
    keys = {}
    need(len(rows) == 287 and sum(x.file_size for x in rows) < 460*1024**2, "unexpected ZIP census")
    for row in rows:
        name = row.filename
        parts = name.rstrip("/").split("/")
        need(parts[0] == NAME and all(p not in ("", ".", "..") for p in parts)
             and not any(c in name for c in ("\\", "\x00", "\r", "\n")), "unsafe ZIP path")
        key = tuple(parts)
        need(key not in keys, "ZIP path collision")
        typ = stat.S_IFMT(row.external_attr >> 16)
        need(typ in (0, stat.S_IFDIR if row.is_dir() else stat.S_IFREG), "ZIP nonregular member")
        keys[key] = row.is_dir()
    for key in keys:
        for i in range(1,len(key)):
            need(keys.get(key[:i], True), "ZIP prefix collides with file")

def stage(archive, out):
    need(not out.exists(), "output must be fresh")
    with archive.open("rb") as source:
        need(os.fstat(source.fileno()).st_size == 119809080 and digest(source) == ZIP_SHA, "unexpected archive bytes")
        source.seek(0)
        with zipfile.ZipFile(source) as z:
            rows = z.infolist()
            layout(rows)
            executable = NAME + "/chrome-headless-shell"
            with z.open(executable) as member:
                need(digest(member) == EXE_SHA, "unexpected executable bytes")
            out.mkdir(mode=0o700)
            for r in rows:
                p = out / r.filename
                if r.is_dir():
                    p.mkdir(mode=0o700, parents=True, exist_ok=True)
                else:
                    p.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                    with z.open(r) as src, p.open("xb") as dst:
                        shutil.copyfileobj(src, dst)
                    p.chmod(0o500 if r.filename == executable else 0o400)
    print("bound_chromium_archive_and_executable_no_launch")

if __name__ == "__main__":
    stage(Path(sys.argv[1]), Path(sys.argv[2]))
