"""Select only the test entry encoded by the verified, root-owned guest archive."""
import os
import stat

STOCK = b"stock-launch-v1\n"
COOPERATIVE = b"cooperative-quit-v1\n"
ENTRIES = {STOCK: "/fixture/launch.py", COOPERATIVE: "/fixture/cooperative_packaged_guest.py"}

def read_dispatch(dirfd):
    fd = os.open("boot-profile", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=dirfd)
    with os.fdopen(fd,"rb") as stream:
        old = os.fstat(stream.fileno())
        if (old.st_mode, old.st_uid, old.st_gid, old.st_nlink) != (stat.S_IFREG | 0o444, 0, 0, 1):
            raise ValueError("unexpected boot profile ownership or type")
        if old.st_size not in {len(k) for k in ENTRIES}:
            raise ValueError("unexpected boot profile length")
        key = stream.read(old.st_size + 1)
        def snapshot(s):
            return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns)
        if snapshot(old) != snapshot(os.fstat(stream.fileno())) or snapshot(old) != snapshot(os.stat("boot-profile",dir_fd=dirfd,follow_symlinks=False)):
            raise ValueError("boot profile changed")
        if key not in ENTRIES:
            raise ValueError("unknown boot profile")
        return ENTRIES[key]

def dispatch(directory, runner, args):
    stage="PROFILE"
    try:
        fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
        try:
            entry=read_dispatch(fd)
        finally:
            os.close(fd)
        if entry!=ENTRIES[COOPERATIVE]:
            raise ValueError("cooperative archive has wrong profile")
        stage="BODY"
        print("HUB_COOPERATIVE_PROFILE_DISPATCH",flush=True)
        args[:]=[entry]
        runner(entry,run_name="__main__")
    except (Exception,SystemExit):
        print("HUB_COOPERATIVE_DIAGNOSTIC_STOP_"+stage,flush=True)
        raise

if __name__=="__main__":
    import runpy
    import sys
    dispatch("/fixture",runpy.run_path,sys.argv)
