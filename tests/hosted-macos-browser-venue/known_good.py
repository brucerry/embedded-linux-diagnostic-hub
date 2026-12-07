"""Observe the narrow, locally built AppKit window control in the hosted job."""
import hashlib, os, stat, subprocess, time
from pathlib import Path
from public_first_open import attr, census, observe, scoped, target
from witness_projection import public_window_evidence

APP="Hub Witness Control.app"
IDENTIFIER="com.diagnostic-hub.ci.witness-control"
EXE="HubWitnessControl"

def require(test, code):
    if not test:
        raise ValueError(code)

def gui_facts():
    uid=os.getuid()
    s=os.stat("/dev/console")
    require(uid!=0 and s.st_uid==uid and stat.S_ISCHR(s.st_mode),"control-no-owned-gui")
    subprocess.run(("/bin/launchctl","print",f"gui/{uid}"),stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL,check=True,timeout=3)
    return (uid,s.st_dev,s.st_ino,s.st_rdev)

def signature(bundle):
    yield tuple()
    for f in sorted(bundle.rglob("*")):
        s=f.lstat()
        require(s.st_uid==os.getuid() and not f.is_symlink(),"control-bundle-custody")
        rel=f.relative_to(bundle).as_posix()
        if stat.S_ISDIR(s.st_mode): continue
        require(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and 0<s.st_size<=4*1024*1024,
                "control-bundle-shape")
        yield (rel,hashlib.sha256(f.read_bytes()).hexdigest())

def run_control(bundle,witness,baseline,session,profile,gate):
    require(bundle.name==APP and bundle.resolve(strict=True)==bundle and
            bundle.parent.is_relative_to(Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)) and
            target(bundle)==(IDENTIFIER,EXE) and attr(bundle) is None and
            tuple(signature(bundle))==baseline and gate()=="assessments enabled" and
            profile()==session,"control-preflight")
    launch=observe(witness,"--control-open",str(bundle),timeout=40)
    require(launch.get("outcome")=="running-identity-observed","control-callback-unverified")
    pid,birth=launch.get("pid"),launch.get("launchEpochMs")
    image=bundle/"Contents/MacOS"/EXE
    require(type(pid) is int and pid>1 and type(birth) is int and birth>0 and
            launch.get("runtimeBundle")==str(bundle) and launch.get("executable")==str(image),
            "control-native-identity")
    rows=census()
    start=scoped(rows,pid,bundle)
    require(pid in start and start[pid][1]==str(image),"control-process-identity")
    exact=lambda:census().get(pid,(None,None,None))[1:]==start[pid]
    try:
        require(exact() and tuple(signature(bundle))==baseline and attr(bundle) is None,
                "control-runtime-bytes")
        window=observe(witness,"--observe-window",str(pid),str(birth),str(image),timeout=11)
        report=public_window_evidence(window,exact(),bundle,bundle,launch)
    finally:
        quit=observe(witness,"--quit-observed",str(pid),str(birth),str(image),timeout=22)
    require(quit=={"outcome":"normal-quit-observed"},"control-quit")
    end=time.monotonic()+8
    while time.monotonic()<end:
        rows=census()
        if pid not in rows and not scoped(rows,pid,bundle) and not any(
                start.get(i)==v[1:] for i,v in rows.items()):
            break
        time.sleep(.25)
    else: raise ValueError("control-owned-processes-remain")
    require(gate()=="assessments enabled" and profile()==session and
            tuple(signature(bundle))==baseline and attr(bundle) is None,"control-postflight")
    digest=hashlib.sha256(repr(baseline).encode("utf-8")).hexdigest()
    return dict(report,session=session,sha256=digest,identity="exact",runtimeBytesMatched=True,
                cleanQuit=True,ownedProcessesGone=True,policyUnchanged=True)
