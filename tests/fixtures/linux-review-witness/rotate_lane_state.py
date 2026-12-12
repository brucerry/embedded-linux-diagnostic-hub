"""Retain retired stock lane state and re-create its private XDG roots for control."""
import os
from pathlib import Path
import stat

ROOTS=("config","data","tmp")

def assert_owned_private_directory(path,uid):
    s=path.lstat()
    if not stat.S_ISDIR(s.st_mode) or s.st_uid!=uid or s.st_mode & 0o022:
        raise ValueError("private lane path, owner or mode refused")
    return s

def rotate(home,uid,*,retired,display_empty,registry_empty):
    if any(x is not True for x in (retired,display_empty,registry_empty)):
        raise ValueError("clean retired lane evidence required")
    if uid==0 or home.resolve(strict=True)!=home:
        raise ValueError("dedicated nonroot guest home required")
    parent=assert_owned_private_directory(home,uid)
    previous=home/"retired-stock-lane"
    if os.path.lexists(previous):
        raise ValueError("previous lane state already retained")
    roots=[(home/name,assert_owned_private_directory(home/name,uid)) for name in ROOTS]
    if any(s.st_dev!=parent.st_dev for _,s in roots):
        raise ValueError("cross-device lane path refused")
    previous.mkdir(mode=0o700)
    for path,original in roots:
        fresh=assert_owned_private_directory(path,uid)
        if (fresh.st_dev,fresh.st_ino)!=(original.st_dev,original.st_ino):
            raise ValueError("lane path changed")
        dest=previous/path.name
        if os.path.lexists(dest): raise ValueError("retired path occupied")
        os.rename(path,dest)
        path.mkdir(mode=stat.S_IMODE(original.st_mode))
        path.chmod(stat.S_IMODE(original.st_mode))
    for path,original in roots:
        current=assert_owned_private_directory(path,uid)
        retained=assert_owned_private_directory(previous/path.name,uid)
        if any(path.iterdir()) or stat.S_IMODE(current.st_mode)!=stat.S_IMODE(original.st_mode) or retained.st_ino!=original.st_ino:
            raise ValueError("lane directories not reset as expected")

def rotate_guest(*,retired,display_empty,registry_empty):
    home=Path("/home/tester")
    uid=os.getuid()
    if (os.environ.get("HOME")!=str(home) or uid!=os.geteuid() or uid!=int(os.environ["HUB_EXPECT_UID"])
        or [s.split(':')[0].strip() for s in Path('/proc/net/dev').read_text().splitlines()[2:]]!=["lo"]):
        raise ValueError("isolated standard-user guest required")
    rotate(home,uid,retired=retired,display_empty=display_empty,registry_empty=registry_empty)
