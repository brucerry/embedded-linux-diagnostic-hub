"""Observe only given PIDs and a mount path under private fixture custody."""
import os, time
from pathlib import Path
from mount_id import decoded

def read_bounded(path, limit):
    with open(path, "rb") as handle:
        data=handle.read(limit+1)
    if len(data)>limit:
        raise ValueError("oversize")
    return data

def birth(pid):
    try:
        raw=read_bounded(f"/proc/{pid}/stat",4096)
    except FileNotFoundError:
        return None
    close=raw.rfind(b") ")
    if close < 0 or int(raw.split(b" ",1)[0]) != pid:
        raise ValueError("unknown process identity")
    return int(raw[close+2:].split()[19])

def namespace():
    info=os.stat("/proc/self/ns/mnt")
    return (info.st_dev,info.st_ino)

def snapshot(private_parent, path, known):
    root=Path(private_parent); path=Path(path)
    if not root.is_absolute() or root.resolve(strict=True)!=root or path.parent!=root or not path.name.startswith(".mount_") or root.stat().st_uid!=os.getuid() or root.stat().st_mode & 0o077:
        raise ValueError("unreviewed fixture")
    if not 0<len(known)<=64 or any(type(pid) is not int or pid<2 for pid in known):
        raise ValueError("unbounded PID set")
    ns=namespace()
    try:
        raw=read_bounded("/proc/self/mountinfo",2*1024*1024).decode()
        mounts=[]
        for row in raw.splitlines():
            prefix,sep,_=row.partition(" - ")
            fields=prefix.split()
            if not sep or len(fields)<6:
                raise ValueError("incomplete mountinfo")
            mounts.append((int(fields[0]),decoded(fields[4])))
        processes=[(pid, value) for pid in known if (value:=birth(pid)) is not None]
        try:
            os.lstat(path)
        except FileNotFoundError:
            path_state="absent"
        else:
            path_state="present"
        complete=namespace()==ns
    except (OSError, ValueError, IndexError):
        return dict(complete=False,namespace=ns,observed=time.monotonic_ns())
    return dict(complete=complete,namespace=ns,observed=time.monotonic_ns(),processes=processes,mounts=mounts,path_state=path_state)
