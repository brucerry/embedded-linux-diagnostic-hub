"""Read bounded accessibility status from the admitted test guest bus only."""
import os
import re
import subprocess

BOOL=re.compile(rb"\(<(true|false)>,\)\n")
OWNER=re.compile(rb"\(':([0-9]{1,5}\.[0-9]{1,5})',\)\n")

def inspect(caller, env, admit):
    admit()
    addr=env["DBUS_SESSION_BUS_ADDRESS"]
    args=["/usr/bin/gdbus","call","--address",addr,"--timeout","3"]
    def field(xs, pattern):
        try:
            p=caller(args+xs,capture_output=True,timeout=4,check=False,env=env)
        except (OSError,subprocess.TimeoutExpired):
            return None
        if p.returncode!=0 or p.stderr or len(p.stdout)>128:
            return None
        m=pattern.fullmatch(p.stdout)
        return m[1] if m else None
    # GetNameOwner takes the current name owner only; it does not activate the service.
    owner=field(["--dest","org.freedesktop.DBus","--object-path","/org/freedesktop/DBus",
                 "--method","org.freedesktop.DBus.GetNameOwner","org.a11y.Bus"],OWNER)
    if owner is None: return "GUEST_PRIVATE_A11Y_STATUS unavailable unavailable"
    props=["--dest",":"+owner.decode("ascii"),"--object-path","/org/a11y/bus","--method",
           "org.freedesktop.DBus.Properties.Get","org.a11y.Status"]
    def label(prop):
        v=field(props+[prop],BOOL)
        return v.decode("ascii") if v is not None else "unavailable"
    return "GUEST_PRIVATE_A11Y_STATUS "+label("IsEnabled")+" "+label("ScreenReaderEnabled")

if __name__=="__main__":
    # Reuse user, display, credentials, network, and private session custody checks.
    from read_registry_ownership import scope
    print(inspect(subprocess.run,dict(os.environ),scope),flush=True)
