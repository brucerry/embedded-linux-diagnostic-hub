"""One installed Hub start and ordinary close in a disposable Linux CI container."""
import importlib.util
import os
from pathlib import Path
import re
import stat
import subprocess
import time
from admit_launch import admit
from verify_installed import verify_installed
from wm_close import request_close

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("display_control",HERE/"linux-private-display-control.py")
display=importlib.util.module_from_spec(spec)
spec.loader.exec_module(display)
HOME=Path("/home/tester")
ROOT=HOME/"installed"

def require(x,label):
    if not x:
        raise RuntimeError(label)

def process_start(pid):
    raw=(Path("/proc")/str(pid)/"stat").read_text()
    tail=raw.rsplit(")",1)[1].split()
    return int(tail[19])

def identities():
    rows=set()
    for p in Path("/proc").iterdir():
        if p.name.isdecimal():
            try:
                rows.add((int(p.name),process_start(int(p.name))))
            except FileNotFoundError:
                continue
    return rows

def await_window(d,child,expected_classes,exe,marker):
    until=time.monotonic()+22
    confirmed=None
    while time.monotonic()<until:
        status=child.poll()
        if status is not None:
            print("INSTALLED_EARLY_EXIT",status,flush=True)
            raise RuntimeError("app exited before visible installed window")
        hit=[]
        for w in display.children(d):
            v=display.read_identity(d,w)
            if v is not None and v[0]==child.pid and v[1] in expected_classes and v[2] is True:
                hit.append((w,v[1]))
        require(len(hit)<=1,"ambiguous installed windows")
        if hit and hit[0]==confirmed:
            proc=Path("/proc")/str(child.pid)
            require(process_start(child.pid)==marker and Path(os.readlink(proc/"exe"))==exe,"actual executable identity")
            args=(proc/"cmdline").read_bytes().split(b"\x00")
            require(not {b"--no-sandbox",b"--disable-setuid-sandbox",b"--disable-seccomp-filter-sandbox"}.intersection(args),"sandbox flag refused")
            return hit[0]
        confirmed=hit[0] if hit else None
        time.sleep(.15)
    raise TimeoutError("no stable mapped installed window")

def main():
    print("INSTALLED_CONTROLLER_ENTERED",flush=True)
    uid=os.getuid()
    require(uid==os.geteuid()!=0 and Path("/proc").lstat().st_uid==0,"standard user required")
    links=[s.split(":")[0].strip() for s in Path("/proc/net/dev").read_text().splitlines()[2:]]
    require(links==["lo"],"network must be isolated")
    flags=dict(l.split(":",1) for l in Path("/proc/self/status").read_text().splitlines() if ":" in l)
    require(int(flags["CapEff"],16)==0 and flags["NoNewPrivs"].strip()=="1","container guard")
    require(os.environ.get("HOME")==str(HOME) and re.fullmatch(r":[0-9]+(?:\.0)?",os.environ.get("DISPLAY","")),"private display required")
    auth=Path(os.environ["XAUTHORITY"])
    data=auth.lstat()
    require(stat.S_ISREG(data.st_mode) and data.st_uid==uid and stat.S_IMODE(data.st_mode)==0o600,"display cookie custody")
    with (Path("/sealed-source")/"diagnostic-hub-setup-payload.json").open("rb") as f:
        raw=f.read(4*1024*1024+1)
    require(len(raw)<=4*1024*1024,"descriptor cap")
    klass=admit(ROOT,raw,uid)
    require(verify_installed(ROOT/"app",raw,uid)==81,"installed payload mismatch")
    print("INSTALLED_METADATA_AND_PAYLOAD_ADMITTED",flush=True)
    exe=ROOT/"app/diagnostic-hub"
    profile=HOME/"config"/"DiagnosticHub"/"profiles"/klass.removeprefix("diagnostic-hub-")
    if os.path.lexists(profile):
        st=profile.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid==uid and profile.resolve()==profile and not any(profile.iterdir()),
                "fixture is not first launch")
    x={"HOME":str(HOME),"PATH":"/usr/bin:/bin","LANG":"C.UTF-8","LC_ALL":"C.UTF-8",
       "DISPLAY":os.environ["DISPLAY"],"XAUTHORITY":str(auth),"XDG_CONFIG_HOME":str(HOME/"config"),
       "XDG_DATA_HOME":str(HOME/"data"),"XDG_RUNTIME_DIR":str(HOME/"runtime"),"TMPDIR":str(HOME/"tmp")}
    d=display.open_display(None)
    require(d and not display.children(d),"display not fresh")
    print("INSTALLED_PRIVATE_DISPLAY_ADMITTED",flush=True)
    baseline=identities()
    with (HOME/"installed-launch.log").open("xb") as log:
        child=subprocess.Popen([str(ROOT/"app/AppRun")],env=x,cwd=ROOT,stdin=subprocess.DEVNULL,stdout=log,stderr=log,start_new_session=True)
        try:
            print("INSTALLED_APPRUN_CHILD_STARTED",flush=True)
            marker=process_start(child.pid)
            w,actual_class=await_window(d,child,{klass,klass+".desktop"},exe,marker)
            require(profile.is_dir() and not profile.is_symlink() and profile.resolve()==profile,"dedicated profile was not observed")
            print("INSTALLED_HUB_MAPPED_PID_AND_EXECUTABLE_VERIFIED",flush=True)
            request_close(display.X,d,w,child.pid,actual_class,display.read_identity)
            require(child.wait(timeout=15)==0,"ordinary window close did not exit cleanly")
            until=time.monotonic()+6
            while (identities()-baseline or w in display.children(d)) and time.monotonic()<until:
                time.sleep(.05)
            require(not identities()-baseline and w not in display.children(d),"owned processes or window retained")
            print("INSTALLED_HUB_ORDINARY_CLOSE_AND_PROCESS_RETIREMENT_VERIFIED",flush=True)
        except Exception:
            log.flush()
            with (HOME/"installed-launch.log").open("rb") as f:
                text=f.read(65536).lower()
            guards=((b"no usable sandbox", "SANDBOX_UNAVAILABLE"),(b"suid sandbox", "SANDBOX_HELPER_REFUSED"),
                    (b"failed to move to new namespace","NAMESPACE_REFUSED"),
                    (b"error while loading shared libraries", "LOADER_REFUSED"),
                    (b"missing x server", "X11_UNAVAILABLE"))
            print("INSTALLED_HUB_CLOSED_FAILURE_CLASS",next((label for key,label in guards if key in text),"UNCLASSIFIED"),flush=True)
            raise
        finally:
            display.close_display(d)
            # On a failed test, the outer owned container cleanup retires remnants.
            # Do not signal an application process and call that success.

if __name__=="__main__":
    main()
