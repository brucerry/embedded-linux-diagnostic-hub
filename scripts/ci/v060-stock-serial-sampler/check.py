"""Bounded result checker for the diagnostic, never formal release acceptance."""
import hashlib,importlib.util,json,pathlib,re,sys
want="7229b9e18d6a07f032c84497218533fc43dd5e0e7047ecb1c6d93f08b368d3db"
def read(path,limit):
    with path.open("rb") as f: raw=f.read(limit+1)
    assert 0<len(raw)<=limit
    return json.loads(raw),hashlib.sha256(raw).hexdigest()
def verify(d,e,delivery,size):
    assert size in (1,33)
    assert d["stockImage"]==want and d["delivery"]==delivery and d["MiB"]==size
    assert d["bytes"]==size*1024**2 and d["frames"]==(d["bytes"]+16127)//16128
    assert d["digest"]=={1:"4e29ad18ab9f42d7c233500771a39d7c852b200baf328fd00fbbe3fecea1eb56",33:"5e297952c39cdb37c9fde460787399acb0c23c7531546974096a6ea1ce8db159"}[size]
    assert d["releaseAcceptance"] is False and d["realSerialSource"] is False
    assert d["exportExact"] is True and d["captureDeleted"] is True and d["normalExit"] is True and d["sandbox"] is True
    assert d["resourceScope"]=="main and renderer RSS only"
    assert type(d["sampleCount"]) is int and 4<=d["sampleCount"]<=1000
    assert type(e["driverExit"]) is int and e["driverExit"]==0 and e["noOwnedChildren"] is True and e["releaseAcceptance"] is False
    assert 0<len(e["rows"])<=256
    for k in ("writeMs","readMs","cycleMs","cleanupMs"):
        assert type(d[k]) is int and 0<=d[k]<=165000
    assert d["writeMs"]>0 and d["writeMs"]+d["readMs"]+d["cleanupMs"]<=d["cycleMs"]+2
    if delivery=="fuse": assert re.fullmatch(r"fuse(?:\.[A-Za-z0-9_.-]+)?",d["fsKind"])
    else: assert delivery=="extracted-local-control" and d["fsKind"] is None
    return {k:d[k] for k in ("writeMs","readMs","cycleMs","cleanupMs","sampleCount","bytes","frames")}
def main():
    spec=importlib.util.spec_from_file_location("audit_sampling", pathlib.Path(__file__).resolve().with_name("audit_sampling.py"))
    audit=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(audit)
    assert len(sys.argv)==6
    r,rsha=read(pathlib.Path(sys.argv[1]),8192);e,esha=read(pathlib.Path(sys.argv[2]),262144)
    data=verify(r,e,sys.argv[3],int(sys.argv[4]))
    trace,tsha=read(pathlib.Path(sys.argv[5]),262144)
    coverage=audit.verify_sampling(trace,tsha,r)
    print(json.dumps(dict(data,receiptSHA256=rsha,exitSHA256=esha,sampling=coverage,
                          samplesSHA256=tsha,diagnosticOnly=True),sort_keys=True))
if __name__=="__main__":
    main()
