"""Bounded diagnostic-console capture: no payload or raw log publication."""
import os
import selectors
import signal
import subprocess
import time

MARKERS=tuple(x.encode("ascii") for x in (
    "HUB_GUEST_TEST_ROOT_0755_VERIFIED", "GUEST_RUNTIME_MANIFEST_REHASHED",
    "GUEST_X11_COOKIE_CHECKS_PASSED", "GUEST_AUTHENTIC_HOST_INSTALL_RECORDS",
    "HUB_COOPERATIVE_PROFILE_DISPATCH", "HUB_COOPERATIVE_GUEST_DIAGNOSTIC_ONLY",
    "HUB_GUEST_X11_AUTH_READY"))
REFUSED=b"HUB_GUEST_X11_REFUSED"

def capture(argv, *, deadline_seconds=150, byte_cap=65536, on_child=None):
    raw=bytearray()
    end=time.monotonic()+deadline_seconds
    with subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT,start_new_session=True) as p:
        try:
            if on_child is not None:
                on_child(p.pid,end)
            with selectors.DefaultSelector() as selector:
                selector.register(p.stdout,selectors.EVENT_READ)
                while True:
                    wait=end-time.monotonic()
                    if wait<=0 or not selector.select(wait):
                        raise TimeoutError("guest diagnostic timed out")
                    block=os.read(p.stdout.fileno(),min(4096,byte_cap+1-len(raw)))
                    if not block:
                        break
                    raw.extend(block)
                    if len(raw)>byte_cap:
                        raise ValueError("guest diagnostic console exceeds cap")
            wait=end-time.monotonic()
            if wait<=0:
                raise TimeoutError("guest diagnostic timed out after console exit")
            return p.wait(timeout=wait),bytes(raw)
        finally:
            if p.poll() is None:
                try: os.killpg(p.pid,signal.SIGKILL)
                except ProcessLookupError: pass
                p.wait(timeout=2)

def verify(exit_code, raw):
    if exit_code!=0 or len(raw)>65536:
        raise ValueError("guest diagnostic did not finish cleanly")
    lines=raw.splitlines()
    actual=[line for line in lines if line in MARKERS]
    if REFUSED in lines or tuple(actual)!=MARKERS:
        raise ValueError("guest diagnostic milestones missing, duplicated or out of order")
    return len(actual)
