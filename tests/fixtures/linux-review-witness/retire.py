"""Bounded teardown for an owned direct PTY child in disposable CI."""
import os
import signal
import time

def poll_child(pid, seconds):
    end = time.monotonic() + seconds
    while True:
        observed, status = os.waitpid(pid, os.WNOHANG)
        if observed == pid:
            return os.waitstatus_to_exitcode(status)
        if time.monotonic() >= end:
            return None
        time.sleep(0.02)

def stop_owned_child(pid):
    # Do not signal unrelated runner processes. Container PID1 teardown
    # is an additional independent boundary, not a successful test verdict.
    code = poll_child(pid, 0)
    if code is not None:
        return code
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.kill(pid, sig)
        except ProcessLookupError:
            pass
        code = poll_child(pid, 1)
        if code is not None:
            return code
    raise TimeoutError("owned child retirement unresolved")
