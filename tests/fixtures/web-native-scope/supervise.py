"""In-namespace diagnostic observer; does not signal or qualify browser processes."""
import json
import os
import subprocess
import sys
import time


def observation():
    while True:
        try:
            found, status = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError:
            return ("no_children", sorted(int(x) for x in os.listdir("/proc") if x.isascii() and x.isdigit()))
        if not found:
            return ("children_pending", [])


def require_pid1():
    assert os.getpid() == 1 and os.readlink("/proc/self") == "1"
    with open("/proc/net/dev", encoding="ascii") as dev:
        assert [row.partition(":")[0].strip() for row in dev if ":" in row] == ["lo"]
    with open("/proc/self/uid_map", encoding="ascii") as mapping:
        inside, outer, count = map(int, mapping.read().split())
        assert inside == 0 and outer > 0 and count == 1


def wait_empty(deadline):
    while time.monotonic() < deadline:
        state, pids = observation()
        if state == "no_children":
            assert pids == [1], ("unexpected procfs inventory", pids)
            return
        time.sleep(0.025)
    raise RuntimeError("natural child retirement not observed before deadline")


def controlled_orphan():
    read, release = os.pipe()
    launcher = os.fork()
    if launcher == 0:
        os.close(release)
        if os.fork() == 0:
            marker = os.read(read, 1)
            os._exit(0 if marker == b"x" else 1)
        os._exit(0)
    os.close(read)
    assert os.waitpid(launcher, 0) == (launcher, 0)
    assert observation()[0] == "children_pending"
    os.write(release, b"x")
    os.close(release)
    wait_empty(time.monotonic() + 3)


if __name__ == "__main__":
    require_pid1()
    if sys.argv[1:] == ["--control"]:
        controlled_orphan()
        print(json.dumps({"control_pending": True, "natural_empty": True, "releaseAcceptance": False}))
    else:
        args = sys.argv[1:]
        timeout_seconds = 18
        if args[:1] == ["--web-archive-build-budget"]:
            timeout_seconds = 90
            args = args[1:]
        assert args[:1] == ["--"] and len(args) > 1
        child = subprocess.Popen(args[1:])
        try:
            code = child.wait(timeout=timeout_seconds)
        except subprocess.TimeoutExpired:
            print(f"stage=producer_process outcome=timeout allowed_seconds={timeout_seconds}",
                  file=sys.stderr, flush=True)
            # PID 1 exits and the kernel retires the namespace. This cannot count as normal closure.
            sys.exit(124)
        if code != 0:
            print(f"stage=producer_process outcome=nonzero exit={code}", file=sys.stderr, flush=True)
            sys.exit(1)
        print(f"stage=producer_process outcome=success allowed_seconds={timeout_seconds}", flush=True)
        try:
            wait_empty(time.monotonic() + 3)
        except (AssertionError, RuntimeError):
            print("stage=namespace_retirement outcome=not_observed", file=sys.stderr, flush=True)
            sys.exit(1)
        print(json.dumps({"type":"namespace-natural-retirement","driverExitedZero":True,
                          "echildWhileSupervisorAlive":True,"namespaceProcfsOnlyPID1":True,
                          "releaseAcceptance":False}))
