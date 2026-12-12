"""Qualify the private registry before the stock app has opened anything."""
import os
from pathlib import Path
from passive_atspi import init,desktop,count,call
from private_bus import admit_bus
admit_bus(os.environ.get("DBUS_SESSION_BUS_ADDRESS"),Path(os.environ["XDG_RUNTIME_DIR"]),os.getuid())
assert init() in (0,1)
assert call(count,desktop(0)) == 0, "unexpected registry client"
print("GUEST_PRIVATE_A11Y_BOOT_READY",flush=True)
