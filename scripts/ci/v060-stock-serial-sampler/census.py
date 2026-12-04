"""Diagnostic descendant snapshot; does not prove historical escape or full closure."""
import pathlib
MAX_PROCESSES=32
MAX_THREADS=256
PROC=pathlib.Path('/proc')
def read(p,limit):
    with p.open('rb') as f: out=f.read(limit+1)
    assert len(out)<=limit
    return out
def identity(pid):
    assert type(pid) is int and pid>1
    s=read(PROC/str(pid)/'stat',4096)
    assert s.startswith(str(pid).encode()+b' (')
    cols=s.rsplit(b') ',1)[1].split()
    return int(cols[1]),int(cols[19])
def children(pid):
    found=set()
    tasks=PROC/str(pid)/'task'
    with __import__('os').scandir(tasks) as ds:
        for i,ent in enumerate(ds):
            assert i<MAX_THREADS and ent.name.isdecimal()
            for child in read(pathlib.Path(ent.path)/'children',4096).split():
                assert child.isdigit()
                found.add(int(child))
    return found
def census(root,start):
    assert identity(root)[1]==start
    result={root:identity(root)}; pending=[root]
    while pending:
        parent=pending.pop()
        for child in children(parent):
            assert child not in result and len(result)<MAX_PROCESSES
            parent_id,tick=identity(child)
            assert parent_id==parent
            result[child]=(parent_id,tick); pending.append(child)
    assert all(identity(pid)==value for pid,value in result.items())
    assert all(children(pid)=={n for n,(ppid,_) in result.items() if n!=root and ppid==pid} for pid in result)
    return result
def validate_metrics(rows,start,main,renderer,metrics):
    assert rows[main][1]==start and renderer in rows and renderer!=main
    assert len(metrics)<=MAX_PROCESSES and len(set(metrics))==len(metrics)
    assert set(metrics)<=rows.keys()
    return sorted(rows)

if __name__=='__main__':
    import json,sys
    import runpy; sample=runpy.run_path(str(pathlib.Path(__file__).with_name('sampler.py')))['sample']
    assert len(sys.argv)==5 and len(sys.argv[4])<4096
    main,tick,renderer=map(int,sys.argv[1:4])
    metrics=json.loads(sys.argv[4])
    assert type(metrics) is list and all(type(pid) is int and pid>1 for pid in metrics)
    before=census(main,tick)
    ids=validate_metrics(before,tick,main,renderer,metrics)
    combined=[]
    for pid in ids:
        combined.append(sample(pid,str(before[pid][1])))
    assert census(main,tick)==before
    print(json.dumps(dict(electronMetricsWithinObservedTree=True,visibleProcesses=len(ids),
        electronReported=len(metrics),primaryRendererMatched=True,
        rssSumBytes=sum(x['VmRSS'] for x in combined),
        aggregateUniqueBytesNotMeasured=True,wholeAppShutdownQualified=False)))
