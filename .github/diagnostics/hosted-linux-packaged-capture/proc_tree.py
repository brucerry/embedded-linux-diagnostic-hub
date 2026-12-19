"""Bounded census of an explicit test process group, not all host processes."""
from pathlib import Path
from proc_memory import bounded, identity, sample

def descendants(anchor, group, start, root=Path('/proc'), max_proc=48, max_threads=512):
    todo=[anchor]
    seen=set()
    out=[]
    threads=0
    while todo:
        pid=todo.pop()
        if pid in seen:
            continue
        seen.add(pid)
        if len(seen)>max_proc:
            raise ValueError('owned process scope exceeded')
        proc=root/str(pid)
        g,t,state=identity(proc)
        if g!=group or state=='Z' or (pid==anchor and t!=start) or t<start:
            raise ValueError('process outside pinned scope')
        children=set()
        for task in (proc/'task').iterdir():
            threads+=1
            if threads>max_threads:
                raise ValueError('thread census exceeds bound')
            children.update(int(i) for i in bounded(task/'children').split())
        record=sample(pid,group=group,start=t,root=root)
        if pid==anchor and record['startTicks']!=start:
            raise ValueError('anchor changed')
        out.append(record)
        todo.extend(sorted(children-seen,reverse=True))
    return out
