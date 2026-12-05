"""Fail-closed executable identity witness for a child owned by the test harness."""
import hashlib
import json
import sys
import os
import stat

def birth_and_state(proc):
    fd = os.open("stat", os.O_RDONLY | os.O_CLOEXEC, dir_fd=proc)
    with os.fdopen(fd, "rb") as handle:
        fields = handle.read().rsplit(b") ", 1)[1].split()
    return int(fields[19]), fields[0]

def file_identity(fd):
    before = os.fstat(fd)
    if not stat.S_ISREG(before.st_mode) or not 0 < before.st_size <= 1024 ** 3:
        raise ValueError("not a regular file")
    h = hashlib.sha256()
    offset = 0
    while data := os.pread(fd, 1024 * 1024, offset):
        if offset + len(data) > before.st_size:
            raise ValueError("file grew while measured")
        h.update(data)
        offset += len(data)
    after = os.fstat(fd)
    def key(s):
        return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns
    if key(before) != key(after) or offset != before.st_size:
        raise ValueError("file changed while measured")
    return key(after), h.hexdigest()

def child_birth(pid):
    proc = os.open(f"/proc/{pid}", os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        start, state = birth_and_state(proc)
        if state in {b"Z", b"X", b"x"}:
            raise ValueError("child is not live")
        return start
    finally:
        os.close(proc)

def verify(pid, expected_birth, executable, expected_digest):
    with os.fdopen(os.open(executable, os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as selected:
        proc = os.open(f"/proc/{pid}", os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
        try:
            def check_live():
                start, state = birth_and_state(proc)
                if start != expected_birth or state in {b"Z", b"X", b"x"}:
                    raise ValueError("child identity or liveness changed")
            check_live()
            key, digest = file_identity(selected.fileno())
            if digest != expected_digest:
                raise ValueError("selected executable digest mismatch")
            exe = os.open("exe", os.O_RDONLY | os.O_CLOEXEC, dir_fd=proc)
            try:
                if file_identity(exe) != (key, digest):
                    raise ValueError("running executable is not the selected file")
                again = os.stat("exe", dir_fd=proc)
                if (again.st_dev, again.st_ino, again.st_size, again.st_mtime_ns, again.st_ctime_ns) != key:
                    raise ValueError("running executable changed")
                chosen = os.stat(executable, follow_symlinks=False)
                if (chosen.st_dev, chosen.st_ino, chosen.st_size, chosen.st_mtime_ns, chosen.st_ctime_ns) != key:
                    raise ValueError("selected path changed")
                check_live()
                return {"pid": pid, "start_tick": expected_birth, "executable_sha256": digest}
            finally:
                os.close(exe)
        finally:
            os.close(proc)

if __name__ == "__main__":
    pid, start, exe, expected = sys.argv[1:]
    print(json.dumps(verify(int(pid), int(start), exe, expected)))
