"""Aggregate only explicitly admitted roles from one owned Linux process tree."""
import os
from pathlib import Path
from proc_sample import bounded, sample, start
def identity(p):
    d=Path("/proc")/str(p)
    st=d.stat()
    data=bounded(d/"stat",8192).rsplit(b") ",1)[1].split()
    return (st.st_uid,int(data[19]),int(data[1]))
def collect(owner,workers,*,read=identity,measure=sample,limit=32):
    roles={"main","renderer","gpu","utility","gateway"}
    rows=[owner,*workers]
    if not 1<=len(rows)<=limit or owner[0]!="main" or any(x[0]=="main" for x in workers):
        raise ValueError("invalid process census")
    if len({x[1] for x in rows})!=len(rows) or any(x[0] not in roles or type(x[1]) is not int or x[1]<=1 for x in rows):
        raise ValueError("duplicate or unsupported owner role")
    expected={x[1]:x[2] for x in rows}
    proofs={}
    for role,pid,ticks,exe in rows:
        chain={}
        cur=pid
        for _ in range(12):
            if cur<=1 or cur in chain: raise ValueError("census leaves owned tree")
            value=read(cur)
            chain[cur]=value
            if value[0]!=os.getuid() or (cur in expected and value[1]!=expected[cur]):
                raise ValueError("owner or start changed")
            if cur==owner[1]:break
            cur=value[2]
        else: raise ValueError("too many ancestry hops")
        for k,v in chain.items():
            if k in proofs and proofs[k]!=v: raise ValueError("inconsistent ancestry")
            proofs[k]=v
    values=[measure(pid,ticks,exe) for role,pid,ticks,exe in rows]
    if any(read(pid)!=value for pid,value in proofs.items()): raise ValueError("ancestry changed")
    return {"scope":"explicit-owned-tree-only","roles":[x[0] for x in rows],
            "rssKiB":sum(x["rssKiB"] for x in values),"pssKiB":sum(x["pssKiB"] for x in values),
            "releaseAccepted":False}
