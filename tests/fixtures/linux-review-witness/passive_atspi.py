"""Read one test application's exported controls, never invoke input."""
import ctypes as c
import os
import sys
import time

P=c.c_void_p
T=c.c_int
U=c.c_uint
E=c.POINTER(P)
lib=c.CDLL("libatspi.so.0")
glib=c.CDLL("libglib-2.0.so.0")
def bind(obj,name,result,*args):
    proc=getattr(obj,name)
    proc.restype=result
    proc.argtypes=args
    return proc
init=bind(lib,"atspi_init",T)
desktop=bind(lib,"atspi_get_desktop",P,T)
child=bind(lib,"atspi_accessible_get_child_at_index",P,P,T,E)
count=bind(lib,"atspi_accessible_get_child_count",T,P,E)
pidof=bind(lib,"atspi_accessible_get_process_id",U,P,E)
name=bind(lib,"atspi_accessible_get_name",P,P,E)
role=bind(lib,"atspi_accessible_get_role_name",P,P,E)
state=bind(lib,"atspi_accessible_get_state_set",P,P)
has=bind(lib,"atspi_state_set_contains",T,P,T)
interface=bind(lib,"atspi_accessible_get_action_iface",P,P)
n_actions=bind(lib,"atspi_action_get_n_actions",T,P,E)
action_name=bind(lib,"atspi_action_get_action_name",P,P,T,E)
free=bind(glib,"g_free",None,P)
free_error=bind(glib,"g_error_free",None,P)

def call(func,*args):
    e=P()
    out=func(*args,c.byref(e))
    if e.value:
        free_error(e)
        raise RuntimeError("accessibility request failed")
    return out
def string(func,*args):
    ptr=call(func,*args)
    if not ptr:
        return ""
    try:
        return c.string_at(ptr).decode("utf-8","strict")
    finally:
        free(ptr)
def children(node,limit):
    assert node
    n=call(count,node)
    assert 0<=n<=limit
    for i in range(n):
        x=call(child,node,i)
        assert x
        yield x
def ident(pid):
    p=f"/proc/{pid}"
    uid=os.stat(p).st_uid
    with open(p+"/stat") as f:
        tail=f.read().rsplit(")",1)[1].split()
    return uid,tail[19]

def observe(pid, wanted):
    assert pid>1 and len(wanted)==2 and wanted[0]!=wanted[1]
    assert os.environ["DBUS_SESSION_BUS_ADDRESS"].startswith("unix:")
    assert os.environ["DISPLAY"].startswith(":")
    proof=ident(pid)
    assert proof[0]==os.getuid()
    assert init() in (0,1)
    deadline=time.monotonic()+3
    while time.monotonic()<deadline:
        apps=[x for x in children(desktop(0),8) if call(pidof,x)==pid]
        assert len(apps)<=1
        if apps:
            break
        time.sleep(.08)
    else:
        raise RuntimeError("owned fixture not registered")
    # Bounded throwaway subprocess; all native proxies reclaimed on exit.
    stack=[(apps[0],0)]
    out={}
    visited=0
    while stack:
        node,depth=stack.pop()
        visited+=1
        assert visited<=128 and depth<=12 and call(pidof,node)==pid
        label=string(name,node)
        if label in wanted:
            assert label not in out
            s=state(node)
            a=interface(node)
            assert s and a
            n=call(n_actions,a)
            assert 0<=n<=4
            out[label]=(string(role,node),bool(has(s,8)),bool(has(s,25)),tuple(string(action_name,a,j) for j in range(n)))
        stack.extend((x,depth+1) for x in children(node,32))
    assert ident(pid)==proof
    return out
if __name__=="__main__":
    yes,no="Known test Export","Disabled test Delete"
    out=observe(int(sys.argv[1]),(yes,no))
    assert out[yes]==("push button",True,True,("press","showContextMenu")),out
    assert out[no][1] is False,out
    print("CTYPES_PASSIVE_PASS owned_export=1 disabled_rejected=1 no_input=1")
