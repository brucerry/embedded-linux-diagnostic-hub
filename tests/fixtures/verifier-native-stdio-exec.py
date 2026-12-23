"""Sterile hosted PID1 entry for the inert custody diagnostic. No fixture acquisition."""
import errno
import os
import stat
import sys

PYTHON = "/usr/bin/python3"
TARGET = "tests/native-verifier-process-custody.diagnostic.py"
REPO = "brucerry/embedded-linux-diagnostic-hub"
BRANCH = "refs/heads/ci/v060-verifier-native-custody-ipv4-empty-netlink-20261223"
PARENT = "25940ec4a53b9fc16b681b75ffb31ee156298476"
ENV_KEYS = (
    "GITHUB_ACTIONS", "RUNNER_ENVIRONMENT", "GITHUB_REPOSITORY", "GITHUB_REF",
    "GITHUB_RUN_ATTEMPT", "GITHUB_SHA", "GITHUB_WORKFLOW_SHA", "RUNNER_TEMP",
    "HUB_CUSTODY_PARENT", "HUB_CUSTODY_PRIVATE_ROOT", "HUB_CUSTODY_EXE_SHA256",
    "HUB_CUSTODY_OUTER_PID", "HUB_CUSTODY_OUTER_NET",
    "HUB_CUSTODY_INNER_PID", "HUB_CUSTODY_INNER_NET",
)
phase = "guard"


def need(ok):
    if not ok:
        raise ValueError("hosted entry refused")


def identity(s):
    return s.st_dev, s.st_ino, s.st_mode


def interpreter_pin(s):
    return f"{s.st_dev}:{s.st_ino}:{s.st_mode:x}:{s.st_size}"


def stdio():
    rows = tuple(identity(os.fstat(fd)) for fd in (0, 1, 2))
    need(stat.S_ISFIFO(rows[1][2]))
    need(all(os.get_inheritable(fd) for fd in (0, 1, 2)))
    return rows


def census():
    names = os.listdir("/proc/self/fd")
    need(3 <= len(names) <= 512)
    allowed, seen = {}, set()
    for name in names:
        need(len(name) <= 10 and name.isascii() and name.isdecimal())
        fd = int(name)
        need(str(fd) == name and fd not in seen)
        seen.add(fd)
        try:
            allowed[fd] = os.get_inheritable(fd)
        except OSError as error:
            # listdir's own directory descriptor may already be retired. Accept
            # disappearance only if that exact proc entry is independently absent.
            need(fd > 2 and error.errno == errno.EBADF)
            try:
                os.lstat("/proc/self/fd/" + name)
            except FileNotFoundError:
                continue
            need(False)
    need(all(allowed.get(fd) is True for fd in (0, 1, 2)))
    return allowed


def safe_status():
    # No worker exists here. Diagnostic delivery is best effort, not success.
    try:
        first = os.fstat(1)
        if not stat.S_ISFIFO(first.st_mode):
            return
        fd = os.open("/proc/self/fd/1", os.O_WRONLY | os.O_NONBLOCK | os.O_CLOEXEC)
        try:
            if identity(os.fstat(fd)) != identity(first):
                return
            data = ("HUB_INERT_CUSTODY_EXEC_REFUSED phase=" + phase + " custody=not-started\n").encode("ascii")
            if len(data) <= 128:
                os.write(fd, data)
        finally:
            os.close(fd)
    except BaseException:
        pass


def main():
    global phase
    need(len(sys.argv) == 1 and os.uname().sysname == "Linux" and
         os.uname().machine == "x86_64" and os.getuid() > 0 and
         os.getuid() == os.geteuid() and os.getpid() == 1 and os.getppid() == 0)
    env = {key: os.environ[key] for key in ENV_KEYS}
    need(env["GITHUB_ACTIONS"] == "true" and env["RUNNER_ENVIRONMENT"] == "github-hosted" and
         env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == BRANCH and
         env["GITHUB_RUN_ATTEMPT"] == "1" and env["GITHUB_SHA"] == env["GITHUB_WORKFLOW_SHA"] and
         env["HUB_CUSTODY_PARENT"] == PARENT and os.execve in os.supports_fd)
    need(all(env["HUB_CUSTODY_OUTER_" + role.upper()] !=
             env["HUB_CUSTODY_INNER_" + role.upper()] ==
             os.readlink("/proc/self/ns/" + role) for role in ("pid", "net")))
    env.update(PATH="/usr/bin:/bin", LANG="C")

    phase = "private-namespace"
    need({name for name in os.listdir("/proc") if name.isascii() and name.isdecimal()} == {"1"})

    phase = "interpreter"
    pin = os.environ["HUB_CUSTODY_INTERPRETER_PIN"]
    exe = os.open(PYTHON, os.O_RDONLY | os.O_CLOEXEC | os.O_NONBLOCK)
    info = os.fstat(exe)
    need(exe > 2 and stat.S_ISREG(info.st_mode) and not info.st_mode & 0o022 and
         interpreter_pin(info) == pin == interpreter_pin(os.stat(PYTHON)) ==
         interpreter_pin(os.stat(sys.executable)) and not os.get_inheritable(exe))

    phase = "stdio"
    original_stdio = stdio()
    phase = "descriptor-census"
    before = census()
    need(before.get(exe) is False)
    phase = "descriptor-mark"
    for fd, inheritable in before.items():
        if fd > 2 and inheritable:
            # Change only this process descriptor flag, never shared file flags.
            os.set_inheritable(fd, False)
    phase = "descriptor-recheck"
    after = census()
    need(after.keys() == before.keys() and
         all(not flag for fd, flag in after.items() if fd > 2) and
         stdio() == original_stdio)

    phase = "exec"
    need(interpreter_pin(os.fstat(exe)) == pin and not os.get_inheritable(exe))
    # Same PID1. Exec closes all marked descriptors, including the opened ELF
    # descriptor; the diagnostic still runs its original descriptor admission.
    # This sterile entry never ran or acquired the fixture, a verifier, or keys.
    os.execve(exe, [PYTHON, "-I", "-B", TARGET], env)
    need(False)


if __name__ == "__main__":
    try:
        main()
    except BaseException:
        safe_status()
        raise SystemExit(1) from None
