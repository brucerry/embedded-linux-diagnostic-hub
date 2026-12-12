"""Exercise the isolated window manager without launching or changing Hub."""
import os, re, subprocess as sp, sys, time
from pathlib import Path
from focus import connect,close,proc,scoped_focus

def capture(*cmd):
    return sp.check_output(cmd,text=True,timeout=2,env=os.environ)

def read(root=False,window="",prop=""):
    args=["/usr/bin/xprop","-root"] if root else ["/usr/bin/xprop","-id",window]
    return capture(*args,prop).strip()

def xid(text,prop):
    match=re.fullmatch(re.escape(prop)+r"\(WINDOW\): window id # (0x[0-9a-f]+)",text)
    return match.group(1) if match else None

def run():
    auth=Path(os.environ["XAUTHORITY"])
    assert re.fullmatch(r":[0-9]{3}",os.environ["DISPLAY"]) and auth.stat().st_uid==os.getuid()
    assert auth.stat().st_mode&0o077==0
    assert os.getuid()!=0 and not auth.is_symlink()
    # The fixture creates only its own window pair. No key or pointer input.
    script=Path(__file__).with_name("modal-fixture.py")
    p=sp.Popen([sys.executable,"-B",str(script)],stdout=sp.PIPE,text=True)
    try:
        start=proc(p.pid)
        deadline=time.monotonic()+3
        seen=None
        stable=0
        while time.monotonic()<deadline and p.poll() is None:
            w=xid(read(root=True,prop="_NET_ACTIVE_WINDOW"),"_NET_ACTIVE_WINDOW")
            if w and w!="0x0" and "_NET_WM_STATE_MODAL" in read(window=w,prop="_NET_WM_STATE"):
                if read(window=w,prop="_NET_WM_PID")==f"_NET_WM_PID(CARDINAL) = {p.pid}" and re.search(r"Map State: IsViewable",capture("/usr/bin/xwininfo","-id",w)):
                    parent=xid(read(window=w,prop="WM_TRANSIENT_FOR"),"WM_TRANSIENT_FOR")
                    assert parent and parent not in (w,"0x0")
                    assert read(window=parent,prop="_NET_WM_PID")==f"_NET_WM_PID(CARDINAL) = {p.pid}"
                    d=connect(None)
                    assert d
                    try:
                        f=scoped_focus(d,int(w,16))
                    finally: close(d)
                    witness=(w,parent,f,proc(p.pid))
                    assert witness[-1]==start
                    stable=stable+1 if seen==witness else 1
                    seen=witness
                    if stable==2: break
            time.sleep(.07)
        assert stable==2, "stable active modal not observed"
        assert p.wait(timeout=7)==0
        assert p.stdout and p.stdout.readline().strip()==f"parent={int(seen[1],16)}"
        print("GUEST_OWNED_MODAL_FOCUS_PREFLIGHT_PASSED")
    finally:
        if p.poll() is None:
            p.terminate();p.wait(timeout=2)
if __name__=="__main__": run()
