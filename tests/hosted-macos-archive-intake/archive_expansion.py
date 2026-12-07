"""Read-only provenance helpers. Does not launch Hub or change quarantine."""
import os
import re
import stat
from pathlib import Path
from uuid import UUID

ZIP="Diagnostic-Hub-macos-arm64.zip"
APP="Diagnostic Hub.app"
UTILITY=Path("/System/Library/CoreServices/Applications/Archive Utility.app")
QUARANTINE="com.apple.quarantine"
REGEX=re.compile(r"[a-fA-F0-9]{4};[a-fA-F0-9]{1,16};[^;\x00-\x1f\x7f]{1,128};([a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})")
def event(value):
    if type(value) is not bytes or not 0<len(value)<=1024:
        return None
    try: m=REGEX.fullmatch(value.decode("utf-8"))
    except UnicodeDecodeError: return None
    if m is None: return None
    return UUID(m[1])
def classify_propagation(original, extracted):
    item=event(original)
    if item is None: raise ValueError("browser-quarantine-unverified")
    if extracted is None: return "absent"
    return "browser-event-matches" if event(extracted)==item else "present-other"
def expansion_argv(folder, archive):
    folder,archive=Path(folder),Path(archive)
    if not folder.is_absolute() or folder.resolve(strict=True)!=folder or archive!=folder/ZIP:
        raise ValueError("unexpected-expansion-path")
    parent=folder.lstat()
    if not stat.S_ISDIR(parent.st_mode) or parent.st_uid!=os.getuid() or parent.st_mode&0o077:
        raise ValueError("unowned-expansion-directory")
    if list(folder.iterdir())!=[archive]:
        raise ValueError("expansion-directory-not-fresh")
    file=archive.lstat()
    if not stat.S_ISREG(file.st_mode) or file.st_uid!=os.getuid() or file.st_nlink!=1:
        raise ValueError("unowned-archive")
    return ("/usr/bin/open","-a",str(UTILITY),str(archive))
