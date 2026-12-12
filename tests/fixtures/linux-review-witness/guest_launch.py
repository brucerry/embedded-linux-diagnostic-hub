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
from private_bus import admit_bus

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
    require(int(flags["CapEff"],16)==0 and uid==int(os.environ["HUB_EXPECT_UID"]),"guest nonroot guard")
    require(subprocess.run(["/usr/bin/unshare","--user","--map-root-user","--mount","--pid","--fork","--net","/bin/busybox","true"],timeout=8).returncode==0,"guest namespace guard")
    require(os.getgid()==int(os.environ["HUB_EXPECT_GID"]),"guest standard GID")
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
    x["DBUS_SESSION_BUS_ADDRESS"]=admit_bus(os.environ.get("DBUS_SESSION_BUS_ADDRESS"),HOME/"runtime",uid)
    x["DBUS_SYSTEM_BUS_ADDRESS"]="unix:path=/home/tester/runtime/no-system-bus"
    x["GSETTINGS_SCHEMA_DIR"]="/usr/share/glib-2.0/schemas"
    x["XDG_DATA_DIRS"]="/usr/share"
    x["LIBGL_DRIVERS_PATH"]="/lib/x86_64-linux-gnu/dri"
    x["FONTCONFIG_FILE"]="/etc/fonts/fonts.conf"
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
            deadline=time.monotonic()+32
            sandboxed=False
            summarized=set()
            while not sandboxed and time.monotonic()<deadline:
                for pid,start in identities()-baseline:
                    p=Path("/proc")/str(pid)
                    try:
                        argv=(p/"cmdline").read_bytes().split(bytes((0,)))
                        status=dict(row.split(":",1) for row in (p/"status").read_text().splitlines() if ":" in row)
                        same=process_start(pid)==start
                    except (FileNotFoundError, ProcessLookupError, PermissionError):
                        continue
                    if same and b"--type=renderer" in argv and pid not in summarized:
                        print("GUEST_RENDERER_OBSERVED",len(status.get("NSpid","").split()),status.get("Seccomp","").strip(),
                              status.get("NoNewPrivs","").strip(),argv[0]==os.fsencode(exe),
                              os.path.basename(argv[0])==b"diagnostic-hub",flush=True)
                        summarized.add(pid)
                    tokens=[part for arg in argv for part in arg.split()]
                    rooted=False
                    parent=pid
                    visited=set()
                    try:
                        for hop in range(12):
                            if parent==child.pid:
                                rooted=process_start(child.pid)==marker
                                break
                            if parent<=1 or parent in visited: break
                            visited.add(parent)
                            row=next(line for line in (Path("/proc")/str(parent)/"status").read_text().splitlines() if line.startswith("PPid:"))
                            parent=int(row.split()[1])
                    except (FileNotFoundError, ProcessLookupError, PermissionError,StopIteration):
                        pass
                    if same and rooted and tokens and tokens[0]==os.fsencode(exe) and b"--type=renderer" in tokens:
                        require(not {b"--no-sandbox",b"--disable-setuid-sandbox",b"--disable-seccomp-filter-sandbox"}.intersection(tokens),"renderer sandbox disabling flags")
                        if (status.get("Seccomp","").strip()=="2"
                            and status.get("NoNewPrivs","").strip()=="1"
                            and int(status.get("CapEff","-1"),16)==0
                            and len(status.get("NSpid","").split())>1):
                            sandboxed=True
                            break
                if not sandboxed: time.sleep(.20)
            if not sandboxed:
                for pid,start in sorted(identities()-baseline)[:16]:
                    p=Path("/proc")/str(pid)
                    try:
                        label=(p/"comm").read_text().strip()
                        status=dict(row.split(":",1) for row in (p/"status").read_text().splitlines() if ":" in row)
                        st=(p/"cmdline").read_bytes().split(bytes((0,)))
                        tags=sorted(set(x.decode("ascii","ignore") for x in st if x.startswith(b"--type=")))
                        if status.get("Uid","").split()[0]==str(uid):
                            words=[v for part in st for v in part.split()]
                            print("GUEST_OWNED_PROC_FORM",bool(words),words[:1]==[os.fsencode(exe)], b"--type=renderer" in words,flush=True)
                            print("GUEST_OWNED_PROC",pid,label,status.get("PPid","").strip(),
                                  status.get("NSpid","").strip(),status.get("Seccomp","").strip(),
                                  status.get("NoNewPrivs","").strip(),tags,
                                  any(b"renderer" in arg for arg in st),flush=True)
                    except (FileNotFoundError, ProcessLookupError, PermissionError, IndexError):
                        continue
                with (HOME/"installed-launch.log").open("rb") as f:
                    for row in f.read(65536).lower().splitlines():
                        if any(key in row for key in (b"zygote",b"launch",b"renderer",b"sandbox",b"failed",b"error")):
                            print("GUEST_STARTUP_DIAGNOSTIC",repr(row[:320]),flush=True)
            require(sandboxed,"renderer PID namespace and seccomp not independently observed")
            print("GUEST_RENDERER_PID_NAMESPACE_AND_SECCOMP_VERIFIED",flush=True)

            nav_failure=False
            nav_env={**x,"HUB_EXPECT_UID":str(uid)}
            try:
                receipt=subprocess.run(
                    ["/usr/bin/python3.13","-B","/fixture/observe_export_navigation.py",
                     str(child.pid),str(marker)],env=nav_env,timeout=10,check=False,capture_output=True,
                )
                fail=re.fullmatch(rb"GUEST_EXPORT_NAV_STAGE_FAILURE (boot|scope|registry_init|application_list|application_match|tree|identity_recheck|navigation_control|navigation_action|view_timeout)\n",receipt.stdout)
                if receipt.returncode and fail and not receipt.stderr:
                    print(fail[0].decode("ascii").strip(),flush=True)
                require(receipt.returncode==0 and not receipt.stderr and re.fullmatch(rb"GUEST_EXPORT_NAVIGATION_VISIBLE [1-9][0-9]?\n",receipt.stdout),
                        "unexpected navigation receipt")
                print("GUEST_EXPORT_NAVIGATION_VISIBLE",flush=True)
            except subprocess.TimeoutExpired:
                nav_failure=True
                print("GUEST_EXPORT_NAV_STAGE_FAILURE controller_timeout",flush=True)
                print("GUEST_EXPORT_NAVIGATION_NOT_VERIFIED",flush=True)
            except (RuntimeError,subprocess.SubprocessError):
                nav_failure=True
                print("GUEST_EXPORT_NAVIGATION_NOT_VERIFIED",flush=True)
            request_close(display.X,d,w,child.pid,actual_class,display.read_identity)
            require(child.wait(timeout=15)==0,"ordinary window close did not exit cleanly")
            until=time.monotonic()+6
            while (identities()-baseline or w in display.children(d)) and time.monotonic()<until:
                time.sleep(.05)
            require(not identities()-baseline and w not in display.children(d),"owned processes or window retained")
            print("INSTALLED_HUB_ORDINARY_CLOSE_AND_PROCESS_RETIREMENT_VERIFIED",flush=True)
            require(not nav_failure,"export navigation not verified")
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
