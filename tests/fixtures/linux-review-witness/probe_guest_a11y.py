"""Report a finite stage code before deciding whether the guest can launch."""
import os
from pathlib import Path
from registry_diagnostics import diagnose,count_code
from private_bus import admit_bus

def load():
    from passive_atspi import init,desktop,count,call
    return lambda:init() in (0,1),lambda:call(count,desktop(0))
def admit():
    return admit_bus(os.environ.get("DBUS_SESSION_BUS_ADDRESS"),Path(os.environ["XDG_RUNTIME_DIR"]),os.getuid())

if __name__=="__main__":
    print("GUEST_REGISTRY_DIAG_ENTERED",flush=True)
    code=diagnose(load,admit,count_code)
    print("GUEST_REGISTRY_DIAG_RESULT "+code,flush=True)
    if code!="ready":
        raise SystemExit(1)
    print("GUEST_PRIVATE_A11Y_BOOT_READY",flush=True)
