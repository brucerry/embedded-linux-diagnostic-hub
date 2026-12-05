"""Read fixed, nonce-directory/PID-bound marks. No launch or policy changes."""
import json, os, stat, sys
from pathlib import Path
PHASES=("body","delegate","window-requested")
PAYLOAD=b"hub-lifecycle-v1\n"

def stages(root,pid):
    if not isinstance(pid,int) or isinstance(pid,bool) or pid<=1:
        raise ValueError("lifecycle-invalid-pid")
    if not root.is_absolute() or root.resolve(strict=True)!=root:
        raise ValueError("lifecycle-root")
    fd=os.open(root,os.O_DIRECTORY|os.O_NOFOLLOW|os.O_RDONLY)
    try:
        r=os.fstat(fd)
        if r.st_uid!=os.getuid() or r.st_mode&0o077:
            raise ValueError("lifecycle-owner")
        got=[]
        for name in PHASES:
            try:
                f=os.open(f"launch-{pid}-{name}",os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW,dir_fd=fd)
            except FileNotFoundError:
                break
            try:
                s=os.fstat(f)
                if (not stat.S_ISREG(s.st_mode) or s.st_uid!=os.getuid() or s.st_nlink!=1
                    or s.st_mode&0o077 or s.st_size!=len(PAYLOAD)
                    or os.read(f,len(PAYLOAD)+1)!=PAYLOAD):
                    raise ValueError("lifecycle-marker-invalid")
                got.append(name)
            finally:os.close(f)
        return got
    finally:os.close(fd)

if __name__=="__main__":
    from pathlib import Path
    archive=Path(__file__).resolve().parents[1]/"hosted-macos-archive-intake"
    sys.path.insert(0,str(archive))
    from first_open import run_observer, root_proc
    root=Path(sys.argv[1]).resolve(strict=True)
    app=root/"Hub Witness Control.app"
    image=app/"Contents/MacOS/Hub Witness Control"
    witness=root/"witness"
    row=run_observer(witness,"--control-open",str(app),timeout=40)
    assert row["outcome"]=="running-identity-observed" and row["executable"]==str(image)
    pid,birth=row["pid"],row["launchEpochMs"]
    before=root_proc(pid)
    assert before and before.split(None,5)[5]==str(image)
    try:
        w=run_observer(witness,"--observe-window",str(pid),str(birth),str(image),timeout=11)
        assert root_proc(pid)==before
        got=stages(root/"lifecycle",pid)
        assert got==list(PHASES) and w["outcome"]=="app-window-observed"
    finally:
        assert run_observer(witness,"--quit-observed",str(pid),str(birth),str(image),timeout=22)=={"outcome":"normal-quit-observed"}
    assert root_proc(pid) is None
    print("::notice title=Native AppKit lifecycle markers::"+json.dumps({"nativeStages":got,
        "windowObserved":True,"ordinaryCallback":True,"normalQuit":True,"hubLaunched":False,
        "browserDownload":False,"firstOpenQualified":False}))
