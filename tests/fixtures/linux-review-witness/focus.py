import ctypes as c
import os, re, sys
from pathlib import Path

xid = c.c_ulong
display = c.c_void_p
x = c.CDLL("libX11.so.6")
def api(name, args, result):
    fn = getattr(x, name)
    fn.argtypes, fn.restype = args, result
    return fn
connect = api("XOpenDisplay", [c.c_char_p], display)
close = api("XCloseDisplay", [display], c.c_int)
focus = api("XGetInputFocus", [display,c.POINTER(xid),c.POINTER(c.c_int)], c.c_int)
tree = api("XQueryTree", [display,xid,c.POINTER(xid),c.POINTER(xid),c.POINTER(c.POINTER(xid)),c.POINTER(c.c_uint)], c.c_int)
free = api("XFree", [c.c_void_p], c.c_int)

def proc(pid):
    p = Path(f"/proc/{pid}/stat")
    if p.stat().st_uid != os.getuid():
        raise ValueError("unexpected process owner")
    data = p.read_text()
    if data.split(" ",1)[0] != str(pid):
        raise ValueError("unexpected PID")
    ticks = data.rsplit(") ",1)[1].split()[19]
    if not re.fullmatch(r"[1-9][0-9]{0,19}",ticks):
        raise ValueError("invalid process start")
    return ticks

def scoped_focus(d, expected):
    origin, mode = xid(), c.c_int()
    if not focus(d,c.byref(origin),c.byref(mode)) or origin.value <= 1:
        raise ValueError("no concrete focus")
    cursor = origin.value
    seen = set()
    for _ in range(16):
        if cursor == expected:
            return origin.value
        if cursor <= 1 or cursor in seen:
            break
        seen.add(cursor)
        root, parent, children, count = xid(),xid(),c.POINTER(xid)(),c.c_uint()
        if not tree(d,cursor,c.byref(root),c.byref(parent),c.byref(children),c.byref(count)):
            break
        if children:
            free(children)
        if cursor == root.value:
            break
        cursor = parent.value
    raise ValueError("focus outside expected modal")

if __name__ == "__main__":
    suffix = re.fullmatch(r":[0-9]{3}",os.environ.get("DISPLAY",""))
    if not suffix or not os.environ.get("XAUTHORITY"):
        sys.exit(2)
    expected, pid = int(sys.argv[1],16),int(sys.argv[2])
    before = proc(pid)
    d = connect(None)
    if not d:
        sys.exit(3)
    try:
        f = scoped_focus(d,expected)
        if proc(pid) != before:
            raise ValueError("process replaced")
        print(f"actual_focus={f:#x} approved_ancestor={expected:#x} proc_start={before}")
    except ValueError as err:
        print(str(err),file=sys.stderr)
        sys.exit(4)
    finally:
        close(d)
