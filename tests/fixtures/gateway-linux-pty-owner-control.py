import pathlib
import select
import subprocess

helper = pathlib.Path(__file__).with_name("gateway-linux-pty-owner.py")
ready = b"HUB_OWNED_PTY_READY\r\n"
for mode in ("ordinary-eof", "invalid-input"):
    child = subprocess.Popen(
        ["/usr/bin/python3", "-I", "-B", str(helper)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    try:
        assert select.select([child.stdout], [], [], 4)[0]
        assert child.stdout.readline() == ready
        assert child.poll() is None
        if mode == "invalid-input":
            child.stdin.write(b"PRIVATE-INPUT-MUST-NOT-REACH-SHELL\n")
            child.stdin.flush()
        child.stdin.close()
        assert child.wait(timeout=4) == (0 if mode == "ordinary-eof" else 1)
        assert child.stdout.read() == b""
        assert child.stderr.read() == (b"" if mode == "ordinary-eof" else b"HUB_OWNED_PTY_NONPASS\n")
    finally:
        if not child.stdin.closed:
            child.stdin.close()
        child.wait(timeout=4)  # Never kill or claim normal closure after a deadline.
print("Actual local Linux controlling PTY ready/output, ordinary closed and refused input: PASS")
