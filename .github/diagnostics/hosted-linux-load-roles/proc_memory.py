"""Read-only process samples for an explicit isolated test owner."""
import os, re, time
from pathlib import Path

def bounded(p):
    with p.open(encoding="ascii") as f:
        s=f.read(65537)
    if len(s)>65536: raise ValueError("oversized proc field")
    return s

def identity(proc):
    tail=bounded(proc/'stat').rsplit(') ',1)[1].split()
    return (int(tail[2]),int(tail[19]),tail[0])  # pgrp, start ticks, state

def sample(pid, *, group, start, root=Path('/proc')):
    if any(not isinstance(v,int) or v<2 for v in (pid,group,start)): raise ValueError("invalid identity")
    proc=root/str(pid)
    before=identity(proc)
    if before[:2]!=(group,start) or before[2] == 'Z': raise ValueError("not pinned live process")
    when=time.monotonic_ns()
    mem=bounded(proc/'smaps_rollup')
    measures={}
    for key in ('Rss','Pss','Private_Clean','Private_Dirty','Swap'):
        rows=re.findall(r'^'+key+r':\s*([0-9]{1,12}) kB$',mem,re.M)
        if len(rows)!=1: raise ValueError("memory field unavailable")
        measures[key]=int(rows[0])
    if measures['Pss']>measures['Rss'] or measures['Private_Clean']+measures['Private_Dirty']>measures['Rss']: raise ValueError("inconsistent memory sample")
    fds=sum(1 for _ in (proc/'fd').iterdir())
    after=identity(proc)
    if before[:2]!=after[:2] or after[2]=='Z': raise ValueError("process identity changed")
    return {'atNs':when,'pid':pid,'startTicks':start,'group':group,'fdCount':fds,'memoryKiB':measures}
