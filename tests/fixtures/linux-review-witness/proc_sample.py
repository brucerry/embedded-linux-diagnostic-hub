"""Bounded read-only samples for an independently admitted Linux test PID."""
from pathlib import Path
import os,re,time
def bounded(p,n):
    with p.open("rb") as f:
        blob=f.read(n+1)
    if not 0<len(blob)<=n: raise ValueError("unavailable process record")
    return blob
def start(proc):
    pidstat=bounded(proc/"stat",8192).rsplit(b") ",1)[1].split()
    return int(pidstat[19])
def sample(pid,ticks,exe):
    if type(pid) is not int or pid<=1 or type(ticks) is not int or ticks<=0:
        raise ValueError("positive owned PID and start required")
    if not isinstance(exe,Path) or not exe.is_absolute():
        raise ValueError("exact executable path required")
    proc=Path("/proc")/str(pid)
    def scope():
        return (proc.stat().st_uid==os.getuid() and start(proc)==ticks and
                os.readlink(proc/"exe")==str(exe))
    if not scope(): raise ValueError("process identity changed")
    raw=bounded(proc/"smaps_rollup",32768)
    row={}
    for name,key in [(b"Rss","rssKiB"),(b"Pss","pssKiB")]:
        found=re.findall(rb"^"+name+rb":[ \t]+([0-9]{1,16}) kB$",raw,re.M)
        if len(found)!=1: raise ValueError("missing or ambiguous metric")
        row[key]=int(found[0])
    if row["pssKiB"]>row["rssKiB"] or not scope():
        raise ValueError("receipt no longer valid")
    return dict(row,monotonicNs=time.monotonic_ns(),scope="owned-pid-only",releaseAccepted=False)
