import ctypes as C
f=C.CDLL('libfontconfig.so.1')
f.FcInit.restype=C.c_int
assert f.FcInit()==1
f.FcConfigGetCurrent.restype=C.c_void_p
f.FcConfigGetFonts.argtypes=(C.c_void_p,C.c_int)
f.FcConfigGetFonts.restype=C.POINTER(C.c_int)
config=f.FcConfigGetCurrent()
assert config and f.FcConfigGetFonts(config,0).contents.value>0
print('GUEST_FONTCONFIG_SYSTEM_FONT_VERIFIED',flush=True)
