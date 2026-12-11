"""Prepare-only witness bound to the original collector and exact interpreter."""
import hashlib
import json
from pathlib import Path
import stat
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from bind import bind, FILES_FOR_IMAGE, STDLIB_FOR_IMAGE
from probe import observe
from collect import make

def run(manifest_path, elf_closure_path):
    if manifest_path.is_symlink() or not manifest_path.is_file() or not 0 < manifest_path.stat().st_size <= 1024*1024:
        raise ValueError("unsafe runtime manifest")
    m = json.loads(manifest_path.read_bytes())
    current = make(Path("/usr/bin/Xvfb"), Path("/usr/bin/busybox"), elf_closure_path)
    if m != current:
        raise ValueError("guest runtime recollection mismatch")
    # The trusted collector re-runs the bounded ELF dependency check on every
    # real, nonsymlink .so under the Python tree before admitting that path.
    elf_verified = {"/" + logical for logical, row in current["files"].items()
                    if logical.startswith("usr/lib/python3.13/lib-dynload/")
                    and logical.endswith(".so") and row.get("path") == "/" + logical}
    count = bind(m, observe(), elf_verified)
    for logical in FILES_FOR_IMAGE + STDLIB_FOR_IMAGE:
        row = m["files"].get(logical)
        if not isinstance(row,dict) or type(row.get("bytes")) is not int or not 0 < row["bytes"] <= 160*1024*1024:
            raise ValueError("missing required runtime input: " + logical)
        f = Path(row["path"])
        if not f.is_absolute() or f.resolve(strict=True) != f or not stat.S_ISREG(f.stat().st_mode) or f.stat().st_size != row["bytes"]:
            raise ValueError("runtime source identity mismatch: " + logical)
        with f.open("rb") as fp:
            sha = hashlib.file_digest(fp,"sha256").hexdigest()
        if sha != row.get("sha256"):
            raise ValueError("runtime source digest drift: " + logical)
    return count + len(FILES_FOR_IMAGE) + len(STDLIB_FOR_IMAGE)

if __name__ == '__main__':
    if len(sys.argv) != 3: raise SystemExit("runtime manifest and ELF closure required")
    print("COOPERATIVE_RUNTIME_REQUIREMENTS", run(Path(sys.argv[1]), Path(sys.argv[2])))
