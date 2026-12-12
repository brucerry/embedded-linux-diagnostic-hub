"""Finite read-only classification, no identities exported and no input admitted."""
from dataclasses import dataclass

@dataclass(frozen=True)
class Proc:
    pid:int
    start:int
    uid:int
    parent:int

def classify(entries, expected, read):
    if (not isinstance(expected,Proc) or expected.pid<=1 or expected.start<1
            or expected.uid<=0 or len(entries)>8 or read(expected.pid)!=expected):
        raise ValueError("invalid stock identity or registry size")
    counts=dict(main=0,descendant=0,foreign=0,opaque=0)
    for pid in entries:
        if type(pid) is not int or pid<=1:
            counts["opaque"]+=1
            continue
        ids=set()
        chain=[]
        q=pid
        category="opaque"
        for _ in range(12):
            if q in ids or q<=1:
                category="foreign" if q<=1 else "opaque"
                break
            ids.add(q)
            p=read(q)
            if not isinstance(p,Proc) or p.pid!=q or p.start<1:
                break
            chain.append(p)
            if p.uid!=expected.uid:
                category="foreign"
                break
            if p==expected:
                category="main" if q==pid else "descendant"
                break
            if q==expected.pid:
                break
            q=p.parent
        if any(read(p.pid)!=p for p in chain):
            category="opaque"
        counts[category]+=1
    if read(expected.pid)!=expected:
        raise ValueError("stock process changed")
    return counts
