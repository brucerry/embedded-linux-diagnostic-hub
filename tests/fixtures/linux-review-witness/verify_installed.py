"""Independent installed payload check for the disposable Linux CI test."""
import hashlib
import json
import os
from pathlib import Path
import stat

PIN = "989e2cc869865910f5c6a2afa9193cebb5ef6e8c20492b6bf8189bb14d29c54e"

def hash_file(root, parts, uid, size):
    # Walk from an already opened non-symlink root. Do not follow aliases.
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
    fd = os.dup(root)
    try:
        for part in parts[:-1]:
            child = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = child
            if os.fstat(fd).st_uid != uid:
                raise ValueError("directory owner")
        leaf = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        with os.fdopen(leaf, "rb") as f:
            st = os.fstat(f.fileno())
            if not stat.S_ISREG(st.st_mode) or st.st_uid != uid or st.st_nlink != 1 or st.st_size != size:
                raise ValueError("file identity")
            digest = hashlib.sha256()
            remaining = size
            while remaining:
                block = f.read(min(remaining, 1024**2))
                if not block:
                    raise ValueError("short read")
                digest.update(block)
                remaining -= len(block)
            after = os.fstat(f.fileno())
            if f.read(1) or (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (st.st_size, st.st_mtime_ns, st.st_ctime_ns):
                raise ValueError("file changed")
            return digest.hexdigest()
    finally:
        os.close(fd)

def verify_installed(root, descriptor, uid):
    if hashlib.sha256(descriptor).hexdigest() != PIN:
        raise ValueError("descriptor digest")
    desc = json.loads(descriptor)
    if desc.get("sourceCommit") != "84eaa2f27949c3964950bea0f371b512aab75d91":
        raise ValueError("source mismatch")
    rows = desc["files"]
    if len(rows) != 81:
        raise ValueError("record count")
    seen = set()
    fd = os.open(root, os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY)
    try:
        if os.fstat(fd).st_uid != uid:
            raise ValueError("install owner")
        for row in rows:
            prefix, *parts = row["path"].split("/")
            if prefix != "app" or not parts or set(parts) & {"", ".", ".."} or row["path"] in seen:
                raise ValueError("installed path")
            seen.add(row["path"])
            if row["kind"] != "file" or hash_file(fd, parts, uid, row["bytes"]) != row["sha256"]:
                raise ValueError("installed digest")
    finally:
        os.close(fd)
    return len(seen)
