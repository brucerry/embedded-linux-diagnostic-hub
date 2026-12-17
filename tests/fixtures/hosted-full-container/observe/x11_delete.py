"""Send normal window close only to a selected window on an authenticated private X server."""
import ctypes as c
import os
import re
import subprocess

Window=c.c_ulong
Display=c.c_void_p
Atom=c.c_ulong


class MessageData(c.Union):
    _fields_=[("longs",c.c_long*5),("bytes",c.c_char*20)]


class ClientMessage(c.Structure):
    _fields_=[("type",c.c_int),("serial",c.c_ulong),("send_event",c.c_int),
              ("display",Display),("window",Window),("message_type",Atom),
              ("format",c.c_int),("data",MessageData)]


class Event(c.Union):
    _fields_=[("message",ClientMessage),("pad",c.c_long*24)]


def private_display(env):
    from pathlib import Path
    import stat
    auth = Path(env["XAUTHORITY"])
    assert re.fullmatch(r":[0-9]{2,4}", env["DISPLAY"])
    assert auth.is_file() and not auth.is_symlink()
    st = auth.stat()
    assert st.st_uid == os.getuid() and not stat.S_IMODE(st.st_mode) & 0o077
    assert auth.resolve().is_relative_to(Path(env["HUB_RUNTIME_ROOT"]).resolve())

def select(env, title):
    private_display(env)
    out=subprocess.run(['/usr/bin/xwininfo','-root','-tree'],env=env,check=True,
                       capture_output=True,text=True,timeout=3).stdout
    assert len(out)<=65536
    target=[m[1] for row in out.splitlines()
            if (m:=re.match(r'^\s*(0x[0-9a-f]+) "'+re.escape(title)+r'"(?:[:\s]|$)',row))]
    return target


def request_delete(env, window):
    private_display(env)
    x=c.CDLL('libX11.so.6')
    for name,args,result in [
        ('XOpenDisplay',[c.c_char_p],Display),('XCloseDisplay',[Display],c.c_int),
        ('XInternAtom',[Display,c.c_char_p,c.c_int],Atom),
        ('XGetWMProtocols',[Display,Window,c.POINTER(c.POINTER(Atom)),c.POINTER(c.c_int)],c.c_int),
        ('XSendEvent',[Display,Window,c.c_int,c.c_long,c.POINTER(Event)],c.c_int),
        ('XSync',[Display,c.c_int],c.c_int),('XFree',[c.c_void_p],c.c_int)]:
        fn=getattr(x,name);fn.argtypes=args;fn.restype=result
    d=x.XOpenDisplay(env['DISPLAY'].encode('ascii'))
    assert d
    try:
        addr=int(window,16)
        protocol=x.XInternAtom(d,b'WM_PROTOCOLS',1)
        delete=x.XInternAtom(d,b'WM_DELETE_WINDOW',1)
        assert protocol and delete
        atoms=c.POINTER(Atom)()
        count=c.c_int()
        assert x.XGetWMProtocols(d,addr,c.byref(atoms),c.byref(count))
        try:
            assert 0 < count.value <= 64 and delete in [atoms[i] for i in range(count.value)]
        finally:
            x.XFree(atoms)
        ev=Event()
        ev.message.type=33
        ev.message.display=d
        ev.message.window=addr
        ev.message.message_type=protocol
        ev.message.format=32
        ev.message.data.longs[0]=delete
        assert x.XSendEvent(d,addr,0,0,c.byref(ev))
        x.XSync(d,0)
    finally:
        x.XCloseDisplay(d)
