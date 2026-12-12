"""Observe bounded registration convergence without granting input authority."""
from time import monotonic, sleep

KEYS=("main","descendant","foreign","opaque")

def sample_arrival(read_counts,clock=monotonic,pause=sleep):
    t0=clock()
    prior=-1
    first_seen=None
    hist=[]
    for due in (0.0,0.4,1.0,2.0,4.0):
        remaining=t0+due-clock()
        if remaining>0:
            pause(remaining)
        now=round((clock()-t0)*1000)
        if not 0<=now<=5500 or now<=prior or now+60<round(due*1000):
            raise ValueError("outside bounded monotonic arrival window")
        count=read_counts()
        if (type(count) is not dict or set(count)!=set(KEYS)
                or any(type(count[k]) is not int or count[k]<0 for k in KEYS)
                or sum(count.values())>8):
            raise ValueError("out-of-scope registry observation")
        hist.append((now,tuple(count[k] for k in KEYS)))
        if count["main"]==1 and first_seen is None:
            first_seen=now
        prior=now
    stable=hist[-1][1]==hist[-2][1] and hist[-1][1][0]==1
    return {"first_single_main_ms":first_seen,"stable_single_main":stable,"samples":hist}
