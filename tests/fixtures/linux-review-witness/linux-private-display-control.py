"""Native positive and negative controls for a private hosted X11 display."""
import ctypes as C
import os
from pathlib import Path
import select
import subprocess
import sys
import tempfile

X = C.CDLL("libX11.so.6")
P = C.c_void_p
W = C.c_ulong
I = C.c_int
def bind(name, ret, *params):
    fn = getattr(X, name)
    fn.restype, fn.argtypes = ret, params
    return fn

open_display = bind("XOpenDisplay", P, C.c_char_p)
close_display = bind("XCloseDisplay", I, P)
root_window = bind("XDefaultRootWindow", W, P)
create = bind("XCreateSimpleWindow", W, P, W, I, I, C.c_uint, C.c_uint, C.c_uint, W, W)
map_window = bind("XMapWindow", I, P, W)
sync = bind("XSync", I, P, I)
destroy = bind("XDestroyWindow", I, P, W)
query = bind("XQueryTree", I, P, W, C.POINTER(W), C.POINTER(W), C.POINTER(C.POINTER(W)), C.POINTER(C.c_uint))
free = bind("XFree", I, P)

class WindowAttr(C.Structure):
    _fields_ = [(n,I) for n in ("x","y","width","height","border_width","depth")] + [
        ("visual",P),("root",W),("klass",I),("bit_gravity",I),("win_gravity",I),("backing_store",I),
        ("backing_planes",W),("backing_pixel",W),("save_under",I),("colormap",W),("map_installed",I),
        ("map_state",I),("all_event_masks",C.c_long),("your_event_mask",C.c_long),
        ("do_not_propagate_mask",C.c_long),("override_redirect",I),("screen",P)]
attrs = bind("XGetWindowAttributes", I, P, W, C.POINTER(WindowAttr))

def children(display):
    a,b,ptr,n = W(),W(),C.POINTER(W)(),C.c_uint()
    assert query(display,root_window(display),C.byref(a),C.byref(b),C.byref(ptr),C.byref(n))
    try:
        return list(ptr[:n.value]) if n.value else []
    finally:
        if ptr:
            free(ptr)

from wm_close import Event, request_close

class ClassHint(C.Structure):
    _fields_ = [("name",P),("klass",P)]
intern = bind("XInternAtom",W,P,C.c_char_p,I)
set_class = bind("XSetClassHint",I,P,W,C.POINTER(ClassHint))
get_class = bind("XGetClassHint",I,P,W,C.POINTER(ClassHint))
set_protocols = bind("XSetWMProtocols",I,P,W,C.POINTER(W),I)
next_event = bind("XNextEvent",I,P,C.POINTER(Event))
change_prop = bind("XChangeProperty",I,P,W,W,W,I,I,C.POINTER(C.c_ubyte),I)
get_prop = bind("XGetWindowProperty",I,P,W,W,C.c_long,C.c_long,I,W,C.POINTER(W),C.POINTER(I),
                C.POINTER(W),C.POINTER(W),C.POINTER(P))
CLASS = "HubPrivateCloseFixture"

def read_identity(d,w):
    if w not in children(d):
        return None
    record = WindowAttr()
    if not attrs(d,w,C.byref(record)):
        return None
    a=ClassHint()
    if not get_class(d,w,C.byref(a)):
        return None
    try:
        if not a.klass:
            return None
        klass=C.string_at(a.klass).decode("ascii")
    finally:
        if a.name:
            free(a.name)
        if a.klass:
            free(a.klass)
    out=P()
    kind,mode,n,extra=W(),I(),W(),W()
    atom=intern(d,b"_NET_WM_PID",1)
    cardinal=intern(d,b"CARDINAL",1)
    if not atom or not cardinal:
        return None
    try:
        rc=get_prop(d,w,atom,0,1,0,cardinal,C.byref(kind),C.byref(mode),C.byref(n),C.byref(extra),C.byref(out))
        if rc or kind.value!=cardinal or mode.value!=32 or n.value!=1 or extra.value or not out.value:
            return None
        pid=C.cast(out,C.POINTER(W))[0]
        return pid,klass,record.map_state==2
    finally:
        if out.value:
            free(out)

def fixture():
    d = open_display(None)
    assert d
    w = create(d,root_window(d),10,10,320,160,0,0,0xeeeeee)
    assert w
    protocol=intern(d,b"WM_PROTOCOLS",0)
    delete=intern(d,b"WM_DELETE_WINDOW",0)
    assert set_protocols(d,w,(W*1)(delete),1)
    machine=C.create_string_buffer(CLASS.encode("ascii"))
    ah=ClassHint(C.cast(machine,P),C.cast(machine,P))
    set_class(d,w,C.byref(ah))
    pid=(W*1)(os.getpid())
    change_prop(d,w,intern(d,b"_NET_WM_PID",0),intern(d,b"CARDINAL",0),32,0,C.cast(pid,C.POINTER(C.c_ubyte)),1)
    map_window(d,w)
    sync(d,0)
    print(w,flush=True)
    while True:
        e=Event()
        next_event(d,C.byref(e))
        c=e.client
        if c.type==33 and c.send_event==1 and c.window==w and c.message_type==protocol and c.format==32 and c.data.l[0]==delete:
            break
    destroy(d,w)
    sync(d,0)
    close_display(d)

def test():
    assert os.getuid() == os.geteuid() != 0
    assert os.environ["DISPLAY"].startswith(":")
    auth=Path(os.environ["XAUTHORITY"])
    assert auth.is_file() and not auth.is_symlink() and auth.stat().st_uid == os.getuid()
    with tempfile.TemporaryDirectory() as d:
        wrong=Path(d)/"missing"
        denied=subprocess.run([sys.executable,"-Bs",__file__,"deny"],env=dict(os.environ,XAUTHORITY=str(wrong)),timeout=4,check=False)
        assert denied.returncode == 0, "private display admitted unauthenticated client"
    d=open_display(None)
    assert d and children(d)==[], "display not fresh"
    try:
        cmd=[sys.executable,"-Bs",__file__,"fixture"]
        with subprocess.Popen(cmd,stdout=subprocess.PIPE,stdin=subprocess.DEVNULL) as child:
            try:
                assert select.select([child.stdout],[],[],4)[0], "fixture map deadline"
                w=int(child.stdout.readline(32))
                row=WindowAttr()
                assert children(d)==[w] and attrs(d,w,C.byref(row))==1
                assert row.map_state==2 and (row.width,row.height)==(320,160), "native map not viewable"
                rejected=False
                try:
                    request_close(X,d,w,child.pid+1,CLASS,read_identity)
                except ValueError:
                    rejected=True
                assert rejected and child.poll() is None, "wrong owner unexpectedly closed"
                request_close(X,d,w,child.pid,CLASS,read_identity)
                assert child.wait(timeout=4)==0
                assert children(d)==[], "window retained"
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait(timeout=2)
    finally:
        close_display(d)
    print("PRIVATE_X11_CLOSE_OK COOKIE_REFUSED WRONG_PID_REFUSED WM_DELETE_WINDOW CLEAN_EXIT NO_HUB",flush=True)

if __name__=="__main__":
    if sys.argv[1:]==["fixture"]:
        fixture()
    elif sys.argv[1:]==["deny"]:
        d=open_display(None)
        if d:
            close_display(d)
        sys.exit(1 if d else 0)
    else:
        assert len(sys.argv)==1
        test()
