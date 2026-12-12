"""Build a temporary owned X11 window pair on the isolated test display."""
import ctypes as C, os, socket, time
from focus import api,display,xid,connect,close
from pathlib import Path
dsp=Path(os.environ["XAUTHORITY"])
assert os.environ.get("DISPLAY","").startswith(":") and dsp.is_file() and not dsp.is_symlink()
assert dsp.stat().st_uid==os.getuid() and dsp.stat().st_mode&0o077==0
d=connect(None)
assert d
U=C.c_uint; I=C.c_int; S=C.c_char_p
root=api("XDefaultRootWindow",[display],xid)(d)
make=api("XCreateSimpleWindow",[display,xid,I,I,U,U,U,xid,xid],xid)
store=api("XStoreName",[display,xid,S],I)
mapped=api("XMapWindow",[display,xid],I)
intern=api("XInternAtom",[display,S,I],xid)
hint=api("XSetTransientForHint",[display,xid,xid],I)
change=api("XChangeProperty",[display,xid,xid,xid,I,I,C.c_void_p,I],I)
flush=api("XFlush",[display],I)
def atom(n):
    return intern(d,n.encode(),0)
def prop(win,key,kind,v):
    change(d,win,atom(key),atom(kind),32,0,C.byref(xid(v)),1)
def word(win,k,v,kind="STRING"):
    b=v.encode()
    change(d,win,atom(k),atom(kind),8,0,C.c_char_p(b),len(b))
try:
    parent=make(d,root,70,90,400,250,1,0,0xe0ded3)
    modal=make(d,root,110,140,290,150,1,0,0xdedcd2)
    for w,name in [(parent,"Hub Sandbox Probe Parent"),(modal,"Hub Sandbox Probe Save")]:
        store(d,w,name.encode())
        word(w,"_NET_WM_NAME",name,"UTF8_STRING")
        prop(w,"_NET_WM_PID","CARDINAL",os.getpid())
        word(w,"WM_CLIENT_MACHINE",socket.gethostname())
    hint(d,modal,parent)
    prop(modal,"_NET_WM_WINDOW_TYPE","ATOM",atom("_NET_WM_WINDOW_TYPE_DIALOG"))
    prop(modal,"_NET_WM_STATE","ATOM",atom("_NET_WM_STATE_MODAL"))
    mapped(d,parent);flush(d)
    print(f"parent={parent}",flush=True)
    time.sleep(.7)
    mapped(d,modal);flush(d)
    time.sleep(4)
finally:
    close(d)
