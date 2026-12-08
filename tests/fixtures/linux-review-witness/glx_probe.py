import ctypes as C
import os
assert os.getuid()!=0
x=C.CDLL('libX11.so.6'); gl=C.CDLL('libGL.so.1')
P=C.c_void_p; I=C.c_int; U=C.c_ulong; A=C.POINTER(I)
def api(lib,name,args,result):
    f=getattr(lib,name);f.argtypes=args;f.restype=result;return f
d=api(x,'XOpenDisplay',[C.c_char_p],P)(None);assert d
ver1=I();ver2=I()
assert api(gl,'glXQueryVersion',[P,A,A],I)(d,C.byref(ver1),C.byref(ver2))
assert (ver1.value,ver2.value)>=(1,3)
screen=api(x,'XDefaultScreen',[P],I)(d)
num=I()
# Pbuffer and RGBA capabilities, no hardware or transport requirement.
attrs=(I*7)(0x8010,4,0x8011,1,5,0,0)
fb=api(gl,'glXChooseFBConfig',[P,I,A,A],C.POINTER(P))(d,screen,attrs,C.byref(num))
assert fb and num.value
ctx=api(gl,'glXCreateNewContext',[P,P,I,P,I],P)(d,fb[0],0x8014,None,1);assert ctx
geom=(I*5)(0x8041,16,0x8040,16,0)
surface=api(gl,'glXCreatePbuffer',[P,P,A],U)(d,fb[0],geom);assert surface
current=api(gl,'glXMakeContextCurrent',[P,U,U,P],I)
assert current(d,surface,surface,ctx)
renderer=api(gl,'glGetString',[C.c_uint],C.c_char_p)(0x1f01)
assert renderer and any(s in renderer.lower() for s in (b'llvmpipe',b'softpipe',b'swrast'))
print("GUEST_PRIVATE_SOFTWARE_GLX_CONTEXT_VERIFIED",ver1.value,ver2.value,flush=True)
assert current(d,0,0,None)
api(gl,'glXDestroyPbuffer',[P,U],None)(d,surface)
api(gl,'glXDestroyContext',[P,P],None)(d,ctx)
api(x,'XFree',[P],I)(C.cast(fb,P))
api(x,'XCloseDisplay',[P],I)(d)
