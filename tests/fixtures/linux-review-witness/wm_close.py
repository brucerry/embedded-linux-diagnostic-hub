"""Exact X11 WM_DELETE_WINDOW event, for an independently owned test window only."""
import ctypes as C

W=C.c_ulong
I=C.c_int
P=C.c_void_p
class ClientData(C.Union):
    _fields_=[("b",C.c_char*20),("s",C.c_short*10),("l",C.c_long*5)]
class ClientEvent(C.Structure):
    _fields_=[("type",I),("serial",W),("send_event",I),("display",P),("window",W),
              ("message_type",W),("format",I),("data",ClientData)]
class Event(C.Union):
    _fields_=[("client",ClientEvent),("pad",C.c_long*24)]

def delete_message(display,window,protocols,delete):
    if not all(type(v) is int and 0<v<=0xffffffff for v in (window,protocols,delete)) or not display:
        raise ValueError("missing native identity")
    e=Event()
    e.client.type=33
    e.client.send_event=1
    e.client.display=display
    e.client.window=window
    e.client.message_type=protocols
    e.client.format=32
    e.client.data.l[0]=delete
    return e

def request_close(x,display,window,expected_pid,expected_class,read_identity):
    """Caller must supply an independent exact window observer on the private display."""
    if type(expected_pid) is not int or expected_pid <= 1 or not isinstance(expected_class,str) or not expected_class:
        raise ValueError("expected ownership")
    if read_identity(display,window)!=(expected_pid,expected_class,True):
        raise ValueError("owned viewable window not verified")
    x.XInternAtom.restype=W
    x.XInternAtom.argtypes=[P,C.c_char_p,I]
    protocols=x.XInternAtom(display,b"WM_PROTOCOLS",1)
    delete=x.XInternAtom(display,b"WM_DELETE_WINDOW",1)
    x.XGetWMProtocols.restype=I
    x.XGetWMProtocols.argtypes=[P,W,C.POINTER(C.POINTER(W)),C.POINTER(I)]
    x.XFree.argtypes=[P]
    atom_list,n=C.POINTER(W)(),I()
    if not x.XGetWMProtocols(display,window,C.byref(atom_list),C.byref(n)):
        raise ValueError("window did not advertise a close protocol")
    try:
        if not (protocols and delete and 0<n.value<=64 and delete in atom_list[:n.value]):
            raise ValueError("window did not advertise WM_DELETE_WINDOW")
    finally:
        if atom_list:
            x.XFree(atom_list)
    if read_identity(display,window)!=(expected_pid,expected_class,True):
        raise ValueError("window identity changed")
    e=delete_message(display,window,protocols,delete)
    x.XSendEvent.restype=I
    x.XSendEvent.argtypes=[P,W,I,C.c_long,C.POINTER(Event)]
    x.XFlush.restype=I
    x.XFlush.argtypes=[P]
    if not x.XSendEvent(display,window,0,0,C.byref(e)):
        raise ValueError("display refused the close message")
    x.XFlush(display)
    # This only submits an ICCCM close message. Wait for real exits separately.
