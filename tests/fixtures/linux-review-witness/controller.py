"""Run one frozen Linux setup in a private, networkless hosted test fixture."""
import errno
import os
from pathlib import Path
import pty
import select
import stat
import time

from confirm import Confirmation
from retire import poll_child, stop_owned_child
from verify_installed import PIN, verify_installed
import hashlib

HOME = Path("/home/tester")
PKG = HOME / "envelope"
DEST = HOME / "installed"

def only_controller():
    return sorted(p.name for p in Path("/proc").iterdir() if p.name.isdecimal()) == ["1"]

def require(ok, label):
    if not ok:
        raise RuntimeError(label)

def mount_opts(path):
    rows = [r.split() for r in Path("/proc/self/mountinfo").read_text().splitlines()]
    hits = [row[5].split(",") for row in rows if row[4] == str(path)]
    require(len(hits) == 1, "mount identity refused")
    return set(hits[0])

def directory(path, uid):
    st = path.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == uid and stat.S_IMODE(st.st_mode) == 0o700, "directory identity refused")

def guard():
    uid = os.getuid()
    require(os.getpid() == 1 and uid == os.geteuid() != 0 and only_controller(), "isolated standard user required")
    require(Path("/proc").lstat().st_uid == 0 and Path(os.readlink("/proc/1/exe")).is_absolute(), "proc identity refused")
    flags = dict(r.split(":", 1) for r in Path("/proc/self/status").read_text().splitlines() if ":" in r)
    require(all(int(flags[x], 16) == 0 for x in ("CapEff", "CapPrm")) and flags["NoNewPrivs"].strip() == "1", "privilege guard")
    require([x.split(":")[0].strip() for x in Path("/proc/net/dev").read_text().splitlines()[2:]] == ["lo"], "network guard")
    require("ro" in mount_opts(Path("/")) and "rw" in mount_opts(HOME) and "ro" in mount_opts(PKG), "fixture custody guard")
    directory(HOME, uid)
    directory(PKG, uid)
    require(set(p.name for p in HOME.iterdir()) == {"envelope"}, "home not fresh")
    raw = (PKG / "diagnostic-hub-setup-payload.json").read_bytes()
    require(hashlib.sha256(raw).hexdigest() == PIN, "exact descriptor guard")
    require(verify_installed(PKG / "app", raw, uid) == 81, "source inventory guard")
    return raw

def drive(entry, args, env, absent):
    monitor = Confirmation()
    pid, fd = pty.fork()
    if pid == 0:
        try:
            os.execve(entry, args, env)
        finally:
            os._exit(126)
    retired = False
    limit = time.monotonic() + 145
    try:
        while time.monotonic() < limit:
            if not select.select([fd], [], [], 0.25)[0]:
                continue
            try:
                block = os.read(fd, 4096)
            except OSError as err:
                if err.errno != errno.EIO:
                    raise
                block = b""
            if not block:
                break
            command = monitor.observe(block, absent())
            if command is not None:
                require(os.write(fd, command) == len(command), "short PTY write")
                print("FRESH_INSTALL_EXPECTED_PROMPT_CONFIRMED", flush=True)
        else:
            raise TimeoutError("installer terminal observation deadline")
        code = poll_child(pid, 2)
        require(code is not None, "installer did not retire")
        retired = True
        return monitor, code
    finally:
        os.close(fd)
        if not retired:
            stop_owned_child(pid)

def verify_published_layout(root, raw, uid):
    st = root.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == uid, "published folder custody")
    return verify_installed(root / "app", raw, uid)

def main():
    os.umask(0o077)
    raw = guard()
    for name in ("config", "data", "runtime", "tmp"):
        (HOME / name).mkdir(mode=0o700)
    entry = str(PKG / "app/resources/linux-setup-install.sh")
    env = dict(PATH="/usr/bin:/bin", HOME=str(HOME), LANG="C", LC_ALL="C", TERM="dumb",
               XDG_CONFIG_HOME=str(HOME/"config"), XDG_DATA_HOME=str(HOME/"data"),
               XDG_RUNTIME_DIR=str(HOME/"runtime"), TMPDIR=str(HOME/"tmp"))
    args = [entry, "--install-directory", str(DEST), "--version", "0.6.0",
            "--operation", "install", "--terminal", "--no-menu", "--no-launch"]
    monitor, code = drive(entry, args, env, lambda: not os.path.lexists(DEST))
    print("FRESH_INSTALL_PROCESS_RESULT", code, monitor.sent, monitor.held, monitor.complete, flush=True)
    require(code == 0 and monitor.sent and monitor.complete and not monitor.held and only_controller(),
            "no independent install verdict")
    count = verify_published_layout(DEST, raw, os.getuid())
    require(monitor.verdict(code, count, only_controller()), "installed payload and retirement refused")
    print("FRESH_INSTALL_PAYLOAD_AND_RETIREMENT_OK", count, "NO_APP_LAUNCH", flush=True)

if __name__ == "__main__":
    main()
