"""Confirm an authenticated local X11 connection inside the test namespace."""
import ctypes
import os
import pathlib
import re

assert os.getuid() > 0 and os.geteuid() == os.getuid()
interfaces = [
    line.split(":", 1)[0].strip()
    for line in pathlib.Path("/proc/net/dev").read_text().splitlines()[2:]
    if ":" in line
]
assert interfaces == ["lo"], "Offline namespace has unexpected network interfaces."
display = os.environ["DISPLAY"]
assert re.fullmatch(r":\d+(\.\d+)?", display), "Expected a local X11 display."
authority = pathlib.Path(os.environ["XAUTHORITY"])
assert authority.is_file() and not authority.is_symlink()
# The X11 client library is already required by the packaged Electron runtime.
# XOpenDisplay performs authentication using the temporary authority file;
# neither the file contents nor the cookie are printed.
library = ctypes.CDLL("libX11.so.6")
library.XOpenDisplay.argtypes = [ctypes.c_char_p]
library.XOpenDisplay.restype = ctypes.c_void_p
library.XCloseDisplay.argtypes = [ctypes.c_void_p]
library.XCloseDisplay.restype = ctypes.c_int
connection = library.XOpenDisplay(display.encode("ascii"))
assert connection, "Authenticated X11 display connection failed."
try:
    print("PACKAGED_OFFLINE_X11_AUTHENTICATED", flush=True)
finally:
    assert library.XCloseDisplay(connection) == 0
