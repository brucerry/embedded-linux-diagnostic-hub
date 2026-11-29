"""In-namespace diagnostic observer; does not signal or qualify browser processes."""
import json
import os
from pathlib import Path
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
    assert os.getuid() == os.geteuid() != 0
    caps = dict(l.split(":",1) for l in Path("/proc/self/status").read_text().splitlines() if ":" in l)
    assert all(int(caps[key].strip(),16)==0 for key in ("CapEff","CapPrm","CapAmb"))
    assert not Path("/proc/net/route").read_text().splitlines()[1:]
    assert [l.split(":",1)[0].strip() for l in Path("/proc/net/dev").read_text().splitlines()[2:]] == ["lo"]
    assert not any(Path(p).exists() for p in ("/home/runner","/run/docker.sock","/.ssh",".git"))
    if sys.argv[1:] == ["--control"]:
        controlled_orphan()
        print(json.dumps({"control_pending": True, "natural_empty": True, "releaseAcceptance": False}))
    else:
        assert sys.argv[1:2] == ["--"] and len(sys.argv) > 2
        child = subprocess.Popen(sys.argv[2:])
        assert child.wait(timeout=30) == 0
        wait_empty(time.monotonic() + 3)
        print(json.dumps({"type":"namespace-natural-retirement","driverExitedZero":True,
                          "echildWhileSupervisorAlive":True,"namespaceProcfsOnlyPID1":True,
                          "releaseAcceptance":False}))
