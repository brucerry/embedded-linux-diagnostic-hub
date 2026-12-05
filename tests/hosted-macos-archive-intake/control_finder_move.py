"""One ordinary Finder move of verified test-owned bytes; never change policy."""
import os
from pathlib import Path
import stat
import subprocess

APP="Hub Witness Control.app"
SCRIPT='''on run argv
    set fromApp to POSIX file (item 1 of argv) as alias
    set intoFolder to POSIX file (item 2 of argv) as alias
    tell application "Finder" to move fromApp to intoFolder
end run'''

def move_once(source, destination_dir, *, quarantine, verify, run=subprocess.run):
    path,parent=Path(source),Path(destination_dir)
    if (path.name!=APP or path.resolve(strict=True)!=path or parent.resolve(strict=True)!=parent
        or parent.parent!=path.parent.parent or parent.name!="Applications"):
        raise ValueError("finder-move-scope")
    info=parent.stat()
    if (not stat.S_ISDIR(info.st_mode) or info.st_uid!=os.getuid()
        or info.st_mode&0o077 or any(parent.iterdir())):
        raise ValueError("finder-move-target-not-private-empty")
    verify(path)
    mark=quarantine(path)
    if not mark:raise ValueError("finder-move-unmarked-source")
    try:
        run(("/usr/bin/osascript","-e",SCRIPT,str(path),str(parent)),check=True,
            capture_output=True,timeout=15)
    except (OSError,subprocess.SubprocessError) as exc:
        raise ValueError("finder-move-unavailable") from exc
    dest=parent/APP
    if path.exists() or list(parent.iterdir())!=[dest] or quarantine(dest)!=mark:
        raise ValueError("finder-move-quarantine-or-custody-unverified")
    verify(dest)
    return dest
