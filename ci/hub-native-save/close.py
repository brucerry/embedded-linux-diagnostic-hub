import ctypes as c,sys
x=c.CDLL('libX11.so.6'); U=c.c_ulong; P=c.c_void_p; I=c.c_int
class Message(c.Structure):
    _fields_=[('type',I),('serial',U),('send',I),('display',P),('window',U),('message',U),('format',I),('data',c.c_long*5)]
class Event(c.Union): _fields_=[('m',Message),('pad',c.c_long*24)]
x.XOpenDisplay.argtypes=[c.c_char_p];x.XOpenDisplay.restype=P
x.XInternAtom.argtypes=[P,c.c_char_p,I];x.XInternAtom.restype=U
x.XSendEvent.argtypes=[P,U,I,c.c_long,c.POINTER(Event)]
x.XCloseDisplay.argtypes=[P]
d=x.XOpenDisplay(None);assert d
w=int(sys.argv[1],16);e=Event();e.m.type=33;e.m.display=d;e.m.window=w;e.m.format=32
e.m.message=x.XInternAtom(d,b'WM_PROTOCOLS',0);e.m.data[0]=x.XInternAtom(d,b'WM_DELETE_WINDOW',0)
assert x.XSendEvent(d,w,0,0,c.byref(e));x.XCloseDisplay(d)
