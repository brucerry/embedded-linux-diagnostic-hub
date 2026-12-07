"""Opt-in public native baseline, never a release/installer admission.

Each CLI phase rebinds exact source and custody. Children and output are owned
before waiting. This controller never force-kills or retries unknown children.
The pinned Playwright Electron launcher has its own launch-failure/exit kill
handlers; future runtime effect review must account for those library effects.
No live operation occurs on import.
"""
import hashlib
import json
import os
from pathlib import Path
import selectors
import signal
import shutil
import stat
import subprocess
import sys
import time

sys.dont_write_bytecode = True


def load(name, file):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(file))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

HOST = load("native_host", "linux-native-host.py")
INPUTS = load("native_inputs", "linux-native-inputs.py")
ELF = load("native_elf", "linux-native-elf.py")
OWNERS = []
ACTIVE_ROOT = None
PHASE = "admission"
RUNTIME_DEADLINE = None


def save(path, value):
    INPUTS.COMMON.write(path, json.dumps(value, separators=(",", ":")).encode())

def process_identity(pid):
    value = Path("/proc", str(pid), "stat").read_text().rsplit(") ", 1)[1].split()
    return {"pid": pid, "startTicks": int(value[19])}

def group_members(group):
    rows = []
    for p in Path("/proc").iterdir():
        if not p.name.isdecimal():
            continue
        try:
            fields = (p / "stat").read_text().rsplit(") ", 1)[1].split()
        except (OSError, ProcessLookupError):
            continue
        if int(fields[2]) == group and int(fields[3]) == group:
            rows.append({"pid": int(p.name), "startTicks": int(fields[19]), "state": fields[0]})
    return rows

class Owner:
    def __init__(self, root, role, argv, env, cwd, stdin=None, pass_fds=()):
        self.role, self.root, self.child = role, root, None
        self.count = {"stdout": 0, "stderr": 0}
        self.closed = {"stdout": False, "stderr": False}
        self.captures = {}
        self.expired = False
        OWNERS.append(self)
        for name in self.count:
            self.captures[name] = (root / (role + "." + name)).open("xb")
        self.child = subprocess.Popen(argv, cwd=cwd, env=env, shell=False,
                                      stdin=subprocess.PIPE if stdin is not None else subprocess.DEVNULL,
                                      stdout=subprocess.PIPE, stderr=subprocess.PIPE, close_fds=True,
                                      pass_fds=pass_fds, start_new_session=True, umask=0o022)
        self.original = process_identity(self.child.pid)
        save(root / (role + "-start.json"), {"process": self.original, "role": role,
                                           "ordinaryOutputCap": 1024**2})
        for stream in (self.child.stdout, self.child.stderr):
            os.set_blocking(stream.fileno(), False)
        if stdin is not None:
            self.child.stdin.write(stdin)
            self.child.stdin.close()

    def drain(self):
        for name in self.count:
            stream = getattr(self.child, name)
            if self.closed[name]:
                continue
            try:
                data = os.read(stream.fileno(), 65536)
            except BlockingIOError:
                continue
            if not data:
                stream.close()
                self.closed[name] = True
            else:
                room = max(0, 1024**2 - self.count[name])
                self.captures[name].write(data[:room])
                self.count[name] += len(data)

    def terminal(self):
        return self.child.poll() is not None and all(self.closed.values())

    def finish(self, expected=(0,)):
        code = self.child.wait()
        for stream in self.captures.values():
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
        remaining = group_members(self.child.pid)
        save(self.root / (self.role + "-result.json"), {"process": self.original, "exit": code,
             "closed": self.closed, "bytes": self.count, "expired": self.expired,
             "remainingOriginalGroup": remaining, "broaderRetirementInferred": False})
        HOST.need(code in expected and not self.expired and not remaining, "child")
        HOST.need(all(n <= 1024**2 for n in self.count.values()), "output")

def wait(owner, deadline, expected=(0,)):
    while not owner.terminal():
        for current in OWNERS:
            if current.child is not None and any(not x for x in current.closed.values()):
                current.drain()
        if time.monotonic() > deadline and not owner.expired:
            owner.expired = True
            failure("deadline", pending=True)
        # After expiry only the existing owner drains/reaps; no new operation or signal.
        time.sleep(0.01)
    owner.finish(expected)

def run(root, role, argv, env, cwd, seconds=120, stdin=None):
    owner = Owner(root, role, argv, env, cwd, stdin)
    wait(owner, time.monotonic() + seconds)
    return owner

def failure(reason, pending=False):
    if ACTIVE_ROOT is not None and not (ACTIVE_ROOT / "failure.json").exists():
        save(ACTIVE_ROOT / "failure.json", {"status": "fail", "stage": PHASE,
             "reason": reason if reason in HOST.REASONS else "unexpected", "pendingOwnedResource": pending,
             "qualified": False, "source": os.environ.get("GITHUB_SHA", "")})

def stop_display(server, deadline, preapp=False):
    HOST.need(time.monotonic() <= deadline, "deadline")
    if server.child.poll() is None:
        HOST.need(process_identity(server.child.pid) == server.original, "close")
        server.child.send_signal(signal.SIGTERM)  # Normal stop of this exact owned display only.
    while not server.terminal() and time.monotonic() <= deadline:
        server.drain()
        time.sleep(0.01)
    if not server.terminal():
        failure("close", pending=True)
        hold()
    server.finish(expected=(0, 1, -signal.SIGTERM) if preapp else (0, -signal.SIGTERM))

def hold():
    # Original owners stay accounted for; no new request, app action, signal or cleanup.
    while True:
        for owner in OWNERS:
            if owner.child is not None:
                owner.drain()
                owner.child.poll()
        time.sleep(0.1)

def start_authenticated_display(project, root, host, deadline):
    HOST.physical_policy()
    HOST.display_slot()
    env = {"PATH": "/usr/bin:/bin", "HOME": str(root / "home"), "TMPDIR": str(root / "tmp"),
           "LANG": "C", "LC_ALL": "C", "TZ": "UTC"}
    for name in ("Xvfb", "xauth"):
        HOST.need(HOST.tool(Path("/usr/bin") / name, os.getuid()) == host["tools"][name], "tool")
    cookie = os.urandom(16)
    INPUTS.COMMON.write(root / "Xauthority", b"")
    run(root, "xauth", [host["tools"]["xauth"], "-f", str(root / "Xauthority"), "source", "-"],
        env, project, seconds=10, stdin=("add :177 MIT-MAGIC-COOKIE-1 " + cookie.hex() + "\n").encode())
    read_fd, write_fd = os.pipe()
    server = Owner(root, "display", [host["tools"]["Xvfb"], ":177", "-screen", "0", "1280x800x24",
                   "-nolisten", "tcp", "-auth", str(root / "Xauthority"), "-displayfd", str(write_fd)],
                   env, project, pass_fds=(write_fd,))
    os.close(write_fd)
    os.set_blocking(read_fd, False)
    ready = b""
    ready_deadline = min(deadline, time.monotonic() + 10)
    try:
        while b"\n" not in ready and time.monotonic() < ready_deadline:
            server.drain()
            HOST.need(server.child.poll() is None, "display-ready")
            try:
                part = os.read(read_fd, 16)
                HOST.need(part, "display-ready")
                ready += part
                HOST.need(len(ready) <= 16, "display-ready")
            except BlockingIOError:
                time.sleep(0.01)
        HOST.need(ready == b"177\n", "display-ready")
    finally:
        os.close(read_fd)
    HOST.authenticate_display(cookie, server.original, process_identity)
    cookie = None  # Never serialized, printed or passed as an app argument.
    save(root / "display-ready.json", {"authenticated": True, "ownedServer": server.original,
                                       "qualified": False})
    return server


def run_display_only(project, root, host):
    global PHASE, RUNTIME_DEADLINE
    PHASE = "display"
    deadline = time.monotonic() + 25
    RUNTIME_DEADLINE = deadline
    server = start_authenticated_display(project, root, host, deadline)
    stop_display(server, deadline)
    HOST.display_slot()
    save(root / "display-only.json", {"authenticated": True, "ownedDisplayClosed": True, "qualified": False})


def main():
    global ACTIVE_ROOT, PHASE
    HOST.need(len(sys.argv) == 1, "admission")
    project = Path.cwd()
    image = os.environ.get("REVIEWED_IMAGE", "")
    HOST.need(bool(__import__("re").fullmatch(r"[0-9]{8}[.][0-9]+[.][0-9]+", image)), "admission")
    profile = {"branch": "ci/v060-linux-display-preflight-20261208", "job": "display_preflight",
               "workflow": ".github/workflows/v060-linux-display-preflight.yml", "imageVersion": image}
    sha = HOST.admit(os.environ, {"uid": os.getuid(), "euid": os.geteuid(),
                     "system": os.uname().sysname, "machine": os.uname().machine}, profile)
    HOST.safe_directory(project, os.getuid())
    HOST.need(Path(os.environ["GITHUB_WORKSPACE"]).resolve(strict=True) == project, "source")
    def git(*args):
        return subprocess.run(["/usr/bin/git", *args], cwd=project, check=True, capture_output=True,
                              timeout=5, env={"PATH": "/usr/bin:/bin", "GIT_TERMINAL_PROMPT": "0"}).stdout
    HOST.need(git("rev-parse", "HEAD").decode().strip() == sha and
              git("status", "--porcelain=v1", "--untracked-files=all") == b"", "source")
    event = json.loads(INPUTS.COMMON.read(Path(os.environ["GITHUB_EVENT_PATH"]), 4 * 1024**2))
    HOST.need(event["repository"]["full_name"] == "brucerry/embedded-linux-diagnostic-hub" and
              event["repository"]["private"] is False and event["deleted"] is False and
              event["after"] == sha and event["ref"] == os.environ["GITHUB_REF"], "admission")
    parent = Path(os.environ["RUNNER_TEMP"])
    HOST.safe_directory(parent, os.getuid())
    run_id = os.environ["GITHUB_RUN_ID"]
    HOST.need(run_id.isascii() and run_id.isdecimal() and 0 < len(run_id) <= 20, "admission")
    root = parent / ("hub-display-only-" + run_id)
    root.mkdir(mode=0o700)
    HOST.safe_directory(root, os.getuid())
    row = root.lstat()
    HOST.need(row.st_uid == os.getuid() and stat.S_IMODE(row.st_mode) == 0o700, "custody")
    ACTIVE_ROOT = root
    for name in ("home", "tmp"):
        (root / name).mkdir(mode=0o700)
    host = {"tools": {name: HOST.tool(Path("/usr/bin") / name, os.getuid()) for name in ("Xvfb", "xauth")}}
    run_display_only(project, root, host)
    (root / "Xauthority").unlink()
    print("DISPLAY_PREFLIGHT_ONLY_COMPLETE")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        reason = error.reason if isinstance(error, HOST.Refused) else str(error) if isinstance(error, (INPUTS.InputRefused, ELF.ElfRefused)) else "unexpected"
        reason = reason if reason in HOST.REASONS else "unexpected"
        failure(reason, pending=any(o.child is not None and not o.terminal() for o in OWNERS))
        # Before app submission a known owned display can be stopped normally within
        # its original deadline. Never do this when app closure is unknown or late.
        if PHASE == "display" and not any(o.role == "runtime" for o in OWNERS) and RUNTIME_DEADLINE is not None:
            server = next((o for o in OWNERS if o.role == "display"), None)
            if server is not None and time.monotonic() <= RUNTIME_DEADLINE:
                try:
                    stop_display(server, RUNTIME_DEADLINE, preapp=True)
                except Exception:
                    pass  # The original refusal is retained; owner custody below remains active.
        print("PUBLIC_NATIVE_REFUSED_" + reason.upper())
        if any(o.child is not None and not o.terminal() for o in OWNERS):
            hold()
        raise SystemExit(1)
