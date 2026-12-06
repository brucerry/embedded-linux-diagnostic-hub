"""Check retirement of a single owned driver and its adopted descendants."""
import ctypes
import errno
import json
import os
from pathlib import Path
import subprocess
import sys
import time

def main():
    if len(sys.argv) < 5 or sys.argv[3] != "--":
        return 64
    try:
        grace = float(sys.argv[1])
    except ValueError:
        return 64
    if not 0 <= grace <= 10:
        return 64
    libc = ctypes.CDLL(None, use_errno=True)
    enabled = ctypes.c_int()
    if (libc.prctl(36, 1, 0, 0, 0) != 0
            or libc.prctl(37, ctypes.byref(enabled), 0, 0, 0) != 0
            or enabled.value != 1):
        print("child subreaper unavailable", file=sys.stderr)
        return 2
    rc = subprocess.run(sys.argv[4:], check=False).returncode
    deadline = time.monotonic() + grace
    reaped = 0
    while True:
        try:
            pid, _ = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError as exc:
            if exc.errno != errno.ECHILD:
                raise
            if rc != 0:
                print(f"owned driver exited with status {rc}", file=sys.stderr)
                return 3
            with Path(sys.argv[2]).open("x") as receipt:
                json.dump({"driverExit": 0, "noOwnedChildren": True,
                           "adoptedChildrenReaped": reaped,
                           "releaseAcceptance": False}, receipt)
                receipt.write("\n")
            return 0
        if pid:
            reaped += 1
        if time.monotonic() >= deadline:
            print("owned descendants did not retire within the grace period", file=sys.stderr)
            return 4
        if not pid:
            time.sleep(0.02)

if __name__ == "__main__":
    sys.exit(main())
