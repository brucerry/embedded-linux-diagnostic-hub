"""Classify process-census instability without exposing processes or paths."""
import os
import posixpath
import re

MAX_PIDS = 4096
MAX_ENTRIES = MAX_PIDS + 1024


def census():
    with os.scandir("/proc") as paths:
        out = []
        for index, item in enumerate(paths):
            if index >= MAX_ENTRIES:
                raise OverflowError
            if re.fullmatch(r"[1-9][0-9]*", item.name):
                out.append(item.name)
    return sorted(out)


def parse_identity(raw, pid):
    prefix = pid.encode("ascii") + b" ("
    split = raw.rfind(b") ")
    parts = raw[split + 2:].split()
    if (len(raw) > 8192 or not raw.startswith(prefix) or split < 0 or len(parts) < 20
            or not re.fullmatch(rb"[A-Za-z]", parts[0])
            or not re.fullmatch(rb"[1-9][0-9]{0,19}", parts[19])):
        raise ValueError
    return parts[0], parts[19]


def proc_identity(directory, pid):
    fd = os.open(directory + "/stat", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        return parse_identity(stream.read(8193), pid)


def path_ok(path):
    return (path.startswith("/") and not path.startswith("//") and posixpath.normpath(path) == path
            and not any(c == "\\" or ord(c) < 32 or ord(c) == 127 for c in path))


def classify(uid, list_pids=census, lstat=os.lstat, identity=proc_identity, readlink=os.readlink):
    try:
        before = list_pids()
        if len(before) > MAX_PIDS:
            return "cap"
        for pid in before:
            directory = "/proc/" + pid
            try:
                owner = lstat(directory)
            except FileNotFoundError:
                return "pid-vanished"
            if owner.st_uid != uid:
                continue
            first = identity(directory, pid)
            if first[0] == b"Z":
                continue
            try:
                executable = readlink(directory + "/exe")
            except (PermissionError, FileNotFoundError):
                return "exe-unavailable"
            if not path_ok(executable):
                return "exe-path"
            last = identity(directory, pid)
            fields = ("st_dev", "st_ino", "st_uid", "st_mode", "st_nlink")
            after = lstat(directory)
            if first[1] != last[1] or any(getattr(owner,k) != getattr(after,k) for k in fields):
                return "identity-changed"
        return "stable" if before == list_pids() else "pid-set-changed"
    except OverflowError:
        return "cap"
    except (OSError, ValueError):
        return "proc-read-failure"


if __name__ == "__main__":
    uid = os.getuid()
    assert uid > 0 and os.geteuid() == uid
    result = classify(uid)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="ascii") as out:
        out.write("result=" + result + "\n")
    print("Read-only process census diagnostic completed; no process identifiers recorded.")
