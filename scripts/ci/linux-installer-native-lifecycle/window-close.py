"""CI fixture: request normal close of the exact owned process window."""
import ctypes as c
import os
from pathlib import Path
import re
import sys
import time

X=c.CDLL('libX11.so.6')
def bind(name,restype,*args):
    fn=getattr(X,name);fn.restype=restype;fn.argtypes=args;return fn
P=c.c_void_p; U=c.c_ulong; I=c.c_int
open_display=bind('XOpenDisplay',P,c.c_char_p)
close_display=bind('XCloseDisplay',I,P)
root_window=bind('XDefaultRootWindow',U,P)
atom=bind('XInternAtom',U,P,c.c_char_p,I)
query_tree=bind('XQueryTree',I,P,U,c.POINTER(U),c.POINTER(U),c.POINTER(c.POINTER(U)),c.POINTER(c.c_uint))
prop=bind('XGetWindowProperty',I,P,U,U,c.c_long,c.c_long,I,U,c.POINTER(U),c.POINTER(I),c.POINTER(U),c.POINTER(U),c.POINTER(P))
free=bind('XFree',I,P)
flush=bind('XFlush',I,P)
class Client(c.Structure):
    _fields_=[('type',I),('serial',U),('send_event',I),('display',P),('window',U),
              ('message_type',U),('format',I),('data',c.c_long*5)]
class Event(c.Union):
    _fields_=[('client',Client),('pad',c.c_long*24)]
send=bind('XSendEvent',I,P,U,I,c.c_long,c.POINTER(Event))
def get_words(d,window,field,kind,cap=32):
    data=P();actual=U();n=U();fmt=I();after=U()
    try:
        rc=prop(d,window,field,0,cap,0,kind,c.byref(actual),c.byref(fmt),c.byref(n),c.byref(after),c.byref(data))
        if rc or actual.value!=kind or fmt.value!=32 or not 1<=n.value<=cap or after.value or not data:
            return []
        return list(c.cast(data,c.POINTER(U))[:n.value])
    finally:
        if data:free(data)
def children(d,window):
    buf=c.POINTER(U)();r=U();p=U();n=c.c_uint()
    try:
        ok=query_tree(d,window,c.byref(r),c.byref(p),c.byref(buf),c.byref(n))
        return list(buf[:n.value]) if ok and n.value<=64 and buf else []
    finally:
        if buf:free(buf)
class Attributes(c.Structure):
    _fields_=[('x',I),('y',I),('width',I),('height',I),('border_width',I),('depth',I),
              ('visual',P),('root',U),('class_',I),('bit_gravity',I),('win_gravity',I),
              ('backing_store',I),('backing_planes',U),('backing_pixel',U),('save_under',I),
              ('colormap',U),('map_installed',I),('map_state',I),('all_event_masks',c.c_long),
              ('your_event_mask',c.c_long),('do_not_propagate_mask',c.c_long),('override_redirect',I),
              ('screen',P)]
get_window=bind('XGetWindowAttributes',I,P,U,c.POINTER(Attributes))
def viewable_application_window(d,window):
    attrs=Attributes()
    return bool(get_window(d,window,c.byref(attrs))) and attrs.map_state==2 and not attrs.override_redirect
def request_close(pid,executable):
    assert re.fullmatch(r':(?:18[1-9]|19[0-9]|20[0-9]|21[0-9]|220)',os.environ['DISPLAY'])
    auth=Path(os.environ['XAUTHORITY'])
    assert auth.resolve()==auth and auth.stat().st_uid==os.getuid() and (auth.stat().st_mode&0o077)==0
    proc=Path('/proc')/str(pid)
    assert pid>1 and proc.stat().st_uid==os.getuid() and (proc/'exe').readlink()==executable
    d=open_display(None)
    if not d:raise RuntimeError('private-display-unavailable')
    try:
        pid_atom=atom(d,b'_NET_WM_PID',1); protocol=atom(d,b'WM_PROTOCOLS',1)
        close_atom=atom(d,b'WM_DELETE_WINDOW',1); card=atom(d,b'CARDINAL',1); a=atom(d,b'ATOM',1)
        assert 0 not in (pid_atom,protocol,close_atom,card,a)
        candidates=[w for w in children(d,root_window(d)) if get_words(d,w,pid_atom,card)==[pid]
                    and close_atom in get_words(d,w,protocol,a) and viewable_application_window(d,w)]
        assert len(candidates)==1,'exact owned window unavailable'
        w=candidates[0]
        assert (proc/'exe').readlink()==executable
        msg=Event();msg.client.type=33;msg.client.window=w;msg.client.message_type=protocol;msg.client.format=32
        msg.client.data[0]=close_atom
        assert send(d,w,0,0,c.byref(msg))==1
        flush(d)
    finally:
        close_display(d)
if __name__=='__main__':
    if sys.argv[1:]==['--probe-private-display']:
        assert os.environ['DISPLAY']==':181'
        d=open_display(None)
        if not d:raise SystemExit(1)
        close_display(d)
        raise SystemExit(0)
    request_close(int(sys.argv[1]),Path(sys.argv[2]))
    print('normal-close-requested')
