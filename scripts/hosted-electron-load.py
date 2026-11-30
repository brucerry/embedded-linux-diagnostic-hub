"""Verify selected vendor runtime bytes and load the same-job diagnostic helper only."""
import hashlib
import os
from pathlib import Path
import stat
import subprocess
import sys
import zipfile

assert len(sys.argv)==2
root=Path(sys.argv[1]).resolve(strict=True)
assert root.parent==Path(os.environ["RUNNER_TEMP"]).resolve() and root.name=="helper-only"
assert root.stat().st_uid==os.getuid() and root.stat().st_mode&0o777==0o700
archive=root/"electron.zip"
subprocess.run(["/usr/bin/curl","--fail","--silent","--show-error","--location",
                "--proto","=https","--proto-redir","=https","--max-time","60",
                "--max-filesize","122932200","--output",str(archive),
                "https://github.com/electron/electron/releases/download/v44.5.1/electron-v44.5.1-linux-x64.zip"],
               check=True, timeout=65)
assert archive.stat().st_size==122932200
assert hashlib.sha256(archive.read_bytes()).hexdigest()=="5bcd217611d6843ececd6c9e9c1fcd1da3ab066c43d8b1a9e4b44689a1fba6f5"
runtime=root/"vendor"
runtime.mkdir(mode=0o700)
names={"electron","libffmpeg.so","icudtl.dat","resources.pak","snapshot_blob.bin","v8_context_snapshot.bin"}
with zipfile.ZipFile(archive) as src:
    selected=[x for x in src.infolist() if x.filename in names]
    assert len(selected)==len(names) and {x.filename for x in selected}==names
    assert sum(x.file_size for x in selected)<280_000_000
    for item in selected:
        assert stat.S_ISREG(item.external_attr>>16) and item.file_size>0
        f=runtime/item.filename
        a=src.read(item)
        assert len(a)==item.file_size
        with f.open("xb") as out: out.write(a)
        f.chmod(0o500 if item.filename=="electron" else 0o400)
exe=runtime/"electron"
assert hashlib.sha256(exe.read_bytes()).hexdigest()=="9155dd17c16f0edeaadb74db4fd91e2730511cca83e8b130d59bab57aa4d4e4b"
# No app resources, display, remote access, Electron launcher, or native function invocation.
subprocess.run([str(exe),str(Path(__file__).with_name("hosted-electron-load.cjs")),str(root)],
               cwd=root,env={"HOME":str(root),"PATH":"/usr/bin:/bin","LC_ALL":"C","ELECTRON_RUN_AS_NODE":"1"},
               stdin=subprocess.DEVNULL,check=True,timeout=12)
