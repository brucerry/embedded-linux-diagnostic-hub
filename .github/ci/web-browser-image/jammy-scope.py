"""Private PID1 checks and optional inert browser rendering."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

def check(ok, why):
    if not ok:
        raise ValueError(why)

def visible():
    return {int(p.name) for p in Path("/proc").iterdir() if p.name.isascii() and p.name.isdecimal()}

def isolation():
    check(os.getpid() == 1 and os.getuid() == os.geteuid() != 0, "not an unprivileged PID1 scope")
    check(visible() == {1}, "procfs is not private and empty")
    fields = dict(line.split(":",1) for line in Path("/proc/self/status").read_text().splitlines() if ":" in line)
    check(all(int(fields[k].strip(), 16) == 0 for k in ("CapEff", "CapPrm", "CapAmb")), "unexpected capabilities")
    links = Path("/proc/net/dev").read_text().splitlines()[2:]
    check(all(line.split(":", 1)[0].strip() == "lo" for line in links)
          and not Path("/proc/net/route").read_text().splitlines()[1:], "unexpected network path")
    check(not any(os.path.exists(x) for x in ("/home/runner", "/run/docker.sock", "/github", "/.ssh")), "host state exposed")

def wait_empty():
    deadline=time.monotonic()+4
    while time.monotonic()<deadline:
        try:
            os.waitpid(-1,os.WNOHANG)
        except ChildProcessError:
            return visible() == {1}
        time.sleep(.02)
    return False

def main():
    # Ensure namespace PID1 can be terminated by outer bounded timeout.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    isolation()
    if sys.argv[1:] == ["--preflight"]:
        subprocess.run(["/usr/bin/unshare","--user","--map-root-user","/usr/bin/true"],
                       check=True,timeout=4, stdin=subprocess.DEVNULL)
        check(wait_empty(), "nested user namespace did not retire")
        print("nonroot_pid_mount_net_and_nested_user_namespace_verified")
        return
    check(sys.argv[1:] == ["--render"], "wrong mode")
    for name in ("/tmp/home","/tmp/profile"):
        Path(name).mkdir(mode=0o700)
    browser="/browser/chrome-headless-shell"
    with Path("/tmp/stdout").open("xb") as stdout, Path("/tmp/stderr").open("xb") as stderr:
        proc=subprocess.Popen([browser,"--headless","--disable-background-networking",
              "--user-data-dir=/tmp/profile","--dump-dom","file:///fixture/inert.html"],
              stdout=stdout,stderr=stderr,stdin=subprocess.DEVNULL)
        check(proc.wait(timeout=15)==0, "Chromium did not exit normally")
    out = Path("/tmp/stdout").read_bytes()
    check(len(out)<8192 and b'<p id="probe">hub-inert-render-v1</p>' in out, "fixture did not render")
    check(wait_empty(), "natural PID namespace retirement not observed")
    print(json.dumps({"kind":"inert_chromium_only","render":True,"normal_browser_exit":True,
                      "independent_pid1_empty":True,"product_artifact_exercised":False}))

if __name__ == "__main__":
    main()
