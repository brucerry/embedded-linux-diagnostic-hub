"""Read-only ancestry prototype for a forced-exit test's isolated launcher."""
from dataclasses import dataclass
from pathlib import Path
import os
import subprocess

@dataclass(frozen=True)
class Frame:
    pid: int
    uid: int
    inode: int
    dev: int
    ticks: int
    parent: int

def frame(pid):
    if type(pid) != int or pid <= 1 or pid == os.getpid():
        raise ValueError("invalid process in fixture")
    p=Path("/proc")/str(pid)
    pre=p.stat()
    text=(p/"stat").read_text()
    fields=text[text.rindex(")")+2:].split()
    post=p.stat()
    if pre.st_uid!=os.getuid() or (pre.st_uid,pre.st_dev,pre.st_ino)!=(post.st_uid,post.st_dev,post.st_ino) or fields[0] in {"Z","X"}:
        raise ValueError("process changed or is not owned")
    return Frame(pid,pre.st_uid,pre.st_ino,pre.st_dev,int(fields[19]),int(fields[1]))

def lineage(launcher,target):
    if not isinstance(launcher,subprocess.Popen) or launcher.poll() is not None:
        raise ValueError("launcher is not live")
    root=frame(launcher.pid)
    if root.parent!=os.getpid():
        raise ValueError("launcher is outside this test")
    chain=[]
    pid=target
    for _ in range(12):
        cur=frame(pid)
        chain.append(cur)
        if cur.pid==root.pid:
            if cur!=root or any(frame(item.pid)!=item for item in chain):
                raise ValueError("changed lineage")
            return tuple(chain)
        if cur.parent==os.getpid() or cur.parent in {x.pid for x in chain}:
            raise ValueError("target does not descend from this launcher")
        pid=cur.parent
    raise ValueError("lineage exceeds bound")

def match_after_open(launcher,target,expected):
    if not isinstance(expected,tuple) or not expected or lineage(launcher,target)!=expected:
        raise ValueError("target lineage differs from admission snapshot")
