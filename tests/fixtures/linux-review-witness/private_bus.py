"""Admit the isolated guest session address only, never reuse a system bus."""
from pathlib import Path
import os
import re
import stat

def admit_bus(address, runtime, uid):
    p=runtime/"hub-session"
    expected="unix:path="+str(p)+",guid="
    if not isinstance(address,str) or not address.startswith(expected) or not re.fullmatch(r'[0-9a-f]{32}',address[len(expected):]):
        raise ValueError("unexpected guest session address")
    a,b=runtime.lstat(),p.lstat()
    if runtime.resolve()!=runtime or not stat.S_ISDIR(a.st_mode) or a.st_uid!=uid or stat.S_IMODE(a.st_mode)!=0o700:
        raise ValueError("guest runtime directory custody")
    if not stat.S_ISSOCK(b.st_mode) or b.st_uid!=uid:
        raise ValueError("guest session socket custody")
    return address
