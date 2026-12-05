"""Drive only an owned native Save dialog on the private Xvfb display."""
import ctypes as c
import os
import pathlib
import re
import subprocess
import sys
import stat
import time
pid, dst = int(sys.argv[1]), pathlib.Path(sys.argv[2])
action = sys.argv[3]
assert len(sys.argv) in (4, 5)
assert len(sys.argv) == 4 or sys.argv[4] == "console"
dialog_title = "Export stored console captures" if len(sys.argv) == 5 else "Export stored command captures"
assert action in ("save", "cancel")
root = pathlib.Path(os.environ["HUB_ROUNDTRIP_ROOT"])
assert root == pathlib.Path(os.environ["HUB_TEST_WORK"])
assert dst.parent.parent == root and re.fullmatch(r"(?:capture-(?:[1-9]|1[0-8])\.(?:json|csv|md)|cancelled\.json)", dst.name)
assert dst.is_absolute() and not os.path.lexists(dst)
for owner in (root, dst.parent):
    meta = owner.lstat()
    assert owner.resolve(strict=True) == owner and stat.S_ISDIR(meta.st_mode)
    assert meta.st_uid == os.getuid() and stat.S_IMODE(meta.st_mode) == 0o700
assert re.fullmatch(r":\d+", os.environ["DISPLAY"]) and os.environ.get("XAUTHORITY")
deadline = time.monotonic() + 6
target = None
while time.monotonic() < deadline:
    out = subprocess.check_output(["/usr/bin/xwininfo", "-root", "-tree"], text=True, timeout=2)
    found = re.findall(rf'^\s*(0x[0-9a-f]+) "{re.escape(dialog_title)}":', out, re.M)
    assert len(found) <= 1
    if found:
        prop = subprocess.check_output(["/usr/bin/xprop", "-id", found[0], "_NET_WM_PID"], text=True, timeout=2)
        assert re.search(rf'= {pid}\s*$', prop), "Save dialog PID mismatch: " + prop
        target = int(found[0], 16)
        break
    time.sleep(.05)
assert target, "Save dialog not found on private display: " + out[:4000]
x = c.CDLL("libX11.so.6")
xt = c.CDLL("libXtst.so.6")
x.XOpenDisplay.argtypes = [c.c_char_p]
x.XOpenDisplay.restype = c.c_void_p
x.XStringToKeysym.argtypes = [c.c_char_p]
x.XStringToKeysym.restype = c.c_ulong
x.XKeysymToKeycode.argtypes = [c.c_void_p, c.c_ulong]
x.XKeysymToKeycode.restype = c.c_uint
x.XSetInputFocus.argtypes = [c.c_void_p, c.c_ulong, c.c_int, c.c_ulong]
x.XSync.argtypes = [c.c_void_p, c.c_int]
x.XCloseDisplay.argtypes = [c.c_void_p]
xt.XTestFakeKeyEvent.argtypes = [c.c_void_p, c.c_uint, c.c_int, c.c_ulong]
d = x.XOpenDisplay(None)
assert d
def send(name, down):
    code = x.XKeysymToKeycode(d, x.XStringToKeysym(name.encode()))
    assert code and xt.XTestFakeKeyEvent(d, code, int(down), 0)
def press(name):
    send(name, True); send(name, False)
def ctrl(name):
    send("Control_L", True); press(name); send("Control_L", False)
x.XSetInputFocus(d, target, 2, 0)
x.XSync(d, 0)
ctrl("l"); x.XSync(d, 0); time.sleep(.25)
ctrl("a")
punct = {"/":"slash", ".":"period", "-":"minus", "_":"underscore"}
for char in dst.name:
    shifted = char.isupper() or char == "_"
    if shifted:
        send("Shift_L", True)
    press(punct.get(char, char.lower()))
    if shifted:
        send("Shift_L", False)
x.XSync(d, 0)
time.sleep(.25)
# Owned GTK chooser geometry verified on this private X11 test venue, or refuse.
w = subprocess.check_output(["/usr/bin/xwininfo", "-id", hex(target)], text=True, timeout=2)
for token in ("Absolute upper-left X:  0", "Absolute upper-left Y:  0",
              "Width: 1124", "Height: 822", "Map State: IsViewable"):
    assert token in w, "Unexpected private Save dialog geometry"
xt.XTestFakeMotionEvent.argtypes = [c.c_void_p, c.c_int, c.c_int, c.c_int, c.c_ulong]
xt.XTestFakeButtonEvent.argtypes = [c.c_void_p, c.c_uint, c.c_int, c.c_ulong]
assert xt.XTestFakeMotionEvent(d, 0, 1075 if action == "save" else 982, 799, 0)
assert xt.XTestFakeButtonEvent(d, 1, 1, 0) and xt.XTestFakeButtonEvent(d, 1, 0, 0)
x.XSync(d, 0)
x.XCloseDisplay(d)
print("owned native Save dialog: " + action)
