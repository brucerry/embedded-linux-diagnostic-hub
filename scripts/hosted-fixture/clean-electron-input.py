"""Stage only the exact Electron executable and ffmpeg library for loader inspection."""
import hashlib
from pathlib import Path
import stat
import sys
import zipfile

archive, output = map(Path, sys.argv[1:])
assert archive.stat().st_size == 122932200
assert hashlib.sha256(archive.read_bytes()).hexdigest() == "5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5"
output.mkdir(mode=0o755)
output.chmod(0o755)
with zipfile.ZipFile(archive) as bundle:
    members = [m for m in bundle.infolist() if m.filename in {"electron","libffmpeg.so"}]
    assert len(members) == 2 and {m.filename for m in members} == {"electron","libffmpeg.so"}
    for m in members:
        assert stat.S_ISREG(m.external_attr >> 16) and 0 < m.file_size < 250_000_000
        data = bundle.read(m)
        assert len(data) == m.file_size and data[:6] == b"\x7fELF\x02\x01" and data[18:20] == b"\x3e\0"
        with (output/m.filename).open("xb") as f:
            f.write(data)
        (output/m.filename).chmod(0o555 if m.filename == "electron" else 0o444)
assert hashlib.sha256((output/"electron").read_bytes()).hexdigest() == "9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b"
