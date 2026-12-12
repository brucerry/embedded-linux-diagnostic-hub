"""Classify AT-SPI application entries in one disposable guest namespace."""
import os
import stat
import re
from pathlib import Path
from passive_atspi import init, desktop, children, call, pidof
from private_bus import admit_bus
from registry_ownership import Proc, classify

def scope():
    uid=os.getuid()
    auth=Path("/home/tester/.display-auth")
    ds=auth.lstat()
    links=[row.split(":")[0].strip() for row in Path("/proc/net/dev").read_text().splitlines()[2:]]
    if (uid==0 or uid!=os.geteuid() or str(uid)!=os.environ.get("HUB_EXPECT_UID")
        or os.environ.get("DISPLAY")!=":171" or os.environ.get("XAUTHORITY")!=str(auth)
        or not stat.S_ISREG(ds.st_mode) or ds.st_uid!=uid or stat.S_IMODE(ds.st_mode)!=0o600
        or links!=["lo"]):
        raise ValueError("private guest scope required")
    admit_bus(os.environ.get("DBUS_SESSION_BUS_ADDRESS"),Path("/home/tester/runtime"),uid)

def mapped(pid):
    libraries=("libatk-1.0.so", "libatk-bridge-2.0.so", "libatspi.so")
    try:
        with (Path("/proc")/str(pid)/"maps").open("rb") as h:
            data=h.read(1048577)
        if not data or len(data)>1048576:
            raise ValueError("maps bound exceeded")
    except (OSError,ValueError):
        return [2,2,2]
    return [int(bool(re.search(rb"/"+re.escape(x.encode())+rb"(?:\.[0-9]+)*(?: \(deleted\))?\n",data))) for x in libraries]

def stat_proc(pid):
    if type(pid) is not int or not 1<pid<4_194_305:
        return None
    p=Path("/proc")/str(pid)
    try:
        with (p/"stat").open() as f:
            record=f.read(4097)
        if len(record)>4096 or record.split(" ",1)[0]!=str(pid):
            return None
        tail=record.rsplit(")",1)[1].split()
        return Proc(pid,int(tail[19]),p.stat().st_uid,int(tail[1]))
    except (OSError,ValueError,IndexError):
        return None

def read_summary(pid, start):
    scope()
    proc=stat_proc(pid)
    if not proc or proc.start!=start or proc.uid!=os.getuid():
        raise ValueError("pinned owner does not match")
    if init() not in (0,1):
        raise ValueError("registry init failed")
    ids=[]
    for node in children(desktop(0),8):
        try: ids.append(call(pidof,node))
        except RuntimeError: ids.append(0)
    counts=classify(ids,proc,stat_proc)
    libraries=mapped(pid)
    if stat_proc(pid)!=proc: raise ValueError("owned main changed")
    return counts,libraries

if __name__=="__main__":
    import sys
    try:
        a,libs=read_summary(*map(int,sys.argv[1:]))
    except (ValueError,TypeError,KeyError,AssertionError,OSError):
        print("GUEST_REGISTRY_OWNERSHIP_UNAVAILABLE",flush=True)
        raise SystemExit(1)
    print("GUEST_REGISTRY_OWNERSHIP "+' '.join(str(a[k]) for k in ("main","descendant","foreign","opaque"))+" "+" ".join(map(str,libs)),flush=True)
