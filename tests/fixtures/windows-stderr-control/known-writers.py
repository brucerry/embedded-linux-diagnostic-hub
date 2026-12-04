"""Synthetic inherited stderr wiring only; does not trace product or system."""
import ctypes as c
from ctypes import wintypes as w
import json
import os
from pathlib import Path
import subprocess as sp
import sys
import tempfile
import time

THIS = str(Path(__file__).resolve())
ROWS = {"first": (b"A", 37), "second": (b"B", 61), "decoy": (b"D", 79)}

def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)

def birth():
    if os.name != "nt":
        return None
    k = c.WinDLL("kernel32", use_last_error=True)
    k.GetCurrentProcess.restype = w.HANDLE
    k.GetProcessTimes.argtypes = [w.HANDLE] + [c.POINTER(w.FILETIME)] * 4
    k.GetProcessTimes.restype = w.BOOL
    times = [w.FILETIME() for _ in range(4)]
    require(k.GetProcessTimes(k.GetCurrentProcess(), *map(c.byref, times)), "GetProcessTimes refused")
    return (times[0].dwHighDateTime << 32) | times[0].dwLowDateTime

def await_paths(*paths):
    end = time.monotonic() + 7
    while not all(p.is_file() for p in paths):
        require(time.monotonic() < end, "writer synchronization expired")
        time.sleep(.01)

def writer(root, label):
    token, count = ROWS[label]
    tmp=root/(label+".part")
    tid=None
    if os.name=="nt":
        k=c.WinDLL("kernel32",use_last_error=True)
        k.GetCurrentThreadId.restype=w.DWORD
        tid=int(k.GetCurrentThreadId())
    tmp.write_text(json.dumps({"pid": os.getpid(), "birth": birth(), "thread":tid, "size": count}), encoding="ascii")
    tmp.rename(root/(label+".json"))
    await_paths(root/"go")
    if os.name=="nt":
        import msvcrt
        msvcrt.setmode(2,os.O_BINARY)
    start=time.time_ns()
    time.sleep(.035)
    require(os.write(2, token * count)==count, "short write")
    time.sleep(.035)
    end=time.time_ns()
    (root/(label+".interval")).write_text(json.dumps([start,end]),encoding="ascii")

def command(root, action, *args):
    return [sys.executable, "-IB", THIS, action, str(root), *args]

def parent(root):
    ps=[]
    try:
        for label in ("first","second"):
            ps.append(sp.Popen(command(root,"writer",label), stdin=sp.DEVNULL, stdout=sp.DEVNULL))
        await_paths(root/"first.json",root/"second.json")
        for label,p in zip(("first","second"),ps):
            require(json.loads((root/(label+".json")).read_text(encoding="ascii"))["pid"]==p.pid,"writer PID did not match launched child")
        for p in ps:
            require(p.wait(timeout=8)==0,"writer failed")
    finally:
        for p in ps:
            if p.poll() is None: p.kill()
            p.wait(timeout=2)

def ordinary_file_control(root):
    k=c.WinDLL("kernel32",use_last_error=True)
    k.GetCurrentThreadId.restype=w.DWORD
    path=root/"ordinary-write-4096.bin"
    data=b"F"*4096
    start=time.time_ns()
    fd=os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_BINARY,0o600)
    try:
        require(os.write(fd,data)==len(data),"ordinary file short write")
        os.fsync(fd)
    finally:
        os.close(fd)
    end=time.time_ns()
    require(path.read_bytes()==data,"ordinary file readback failed")
    return {"pid":os.getpid(),"thread":int(k.GetCurrentThreadId()),
            "bytes":len(data),"start_ns":start,"end_ns":end,"verified":True}

def orchestrate(control_path=None):

    with tempfile.TemporaryDirectory(prefix="hub-stderr-synthetic-") as tmp:
        root=Path(tmp)
        with sp.Popen(command(root,"parent"), stdin=sp.DEVNULL, stdout=sp.DEVNULL, stderr=sp.PIPE) as joined:
            with sp.Popen(command(root,"writer","decoy"), stdin=sp.DEVNULL, stdout=sp.DEVNULL, stderr=sp.PIPE) as decoy:
                try:
                    await_paths(*(root/(role+".json") for role in ROWS))
                    rows={role:json.loads((root/(role+".json")).read_text(encoding="ascii")) for role in ROWS}
                    ids={v["pid"] for v in rows.values()}
                    require(len(ids)==3 and joined.pid not in ids and rows["decoy"]["pid"]==decoy.pid,
                            "writers not independent")
                    require(all(p.poll() is None for p in (joined,decoy)),"writer host not live before release")
                    if os.name=="nt":
                        require(all(type(v["birth"]) is int and v["birth"]>0 for v in rows.values()),"missing process creation time")
                    ordinary=ordinary_file_control(root) if control_path is not None and os.name=="nt" else None
                    start_ns=time.time_ns()
                    (root/"go").touch(exist_ok=False)
                    _,j=joined.communicate(timeout=10)
                    _,d=decoy.communicate(timeout=10)
                    require(joined.returncode==decoy.returncode==0,"control process fault")
                    for actual,labels in ((j,("first","second")),(d,("decoy",))):
                        expected=b"".join(ROWS[label][0]*ROWS[label][1] for label in labels)
                        require(sorted(actual)==sorted(expected),"inherited and decoy channel separation failed")
                    for role in ROWS:
                        begin,end=json.loads((root/(role+".interval")).read_text(encoding="ascii"))
                        require(start_ns<=begin<end<=time.time_ns() and end-begin<2*10**9,"invalid individual pipe interval")
                        rows[role].update(start_ns=begin,end_ns=end)
                    if control_path is not None:
                        with control_path.open("x",encoding="ascii") as f:
                            json.dump({"start_ns":start_ns,"end_ns":time.time_ns(),"writers":rows,"ordinary":ordinary},f)
                    print(json.dumps(dict(kind="synthetic-inherited-stderr",
                        platform="windows" if os.name=="nt" else "posix-test",
                        writers=2,decoys=1,sharedBytes=len(j),decoyBytes=len(d),
                        nativeBirthTimes=(os.name=="nt"),osTraceCaptured=False,
                        releaseAcceptance=False)))
                finally:
                    for p in (joined,decoy):
                        if p.poll() is None:p.kill()

if __name__=="__main__":
    if len(sys.argv)==1:orchestrate()
    elif len(sys.argv)==3 and sys.argv[1]=="ground-truth":orchestrate(Path(sys.argv[2]))
    elif len(sys.argv)==3 and sys.argv[1]=="parent":parent(Path(sys.argv[2]))
    elif len(sys.argv)==4 and sys.argv[1]=="writer" and sys.argv[3] in ROWS:writer(Path(sys.argv[2]),sys.argv[3])
    else:raise SystemExit(64)
