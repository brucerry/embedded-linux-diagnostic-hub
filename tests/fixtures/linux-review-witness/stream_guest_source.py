"""Copy single pre-authorized regular file into an unpublished image stream."""
import hashlib
import os
import re
import stat
from contextlib import ExitStack

def snapshot(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)

def copy_admitted(root_fd, relative, length, sha, sink, expected_mode=None):
    parts=relative.split("/")
    if (len(parts)<2 or parts[0]!="app" or len(relative)>320 or
        any(x in (".","..") or not re.fullmatch(r"[a-zA-Z0-9._+\-]+",x) for x in parts)):
        raise ValueError("invalid source member")
    if type(length) is not int or not 0<=length<=512*1024**2 or not re.fullmatch("[a-f0-9]{64}",sha):
        raise ValueError("invalid source binding")
    flags=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC
    with ExitStack() as opened:
        dirfd=root_fd
        for part in parts[:-1]:
            dirfd=os.open(part,flags,dir_fd=dirfd); opened.callback(os.close,dirfd)
        name=parts[-1]
        fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,dir_fd=dirfd)
        opened.callback(os.close,fd)
        before=os.fstat(fd)
        if not stat.S_ISREG(before.st_mode) or before.st_nlink!=1 or before.st_size!=length:
            raise ValueError("source type or size changed")
        if expected_mode is not None and stat.S_IMODE(before.st_mode)!=expected_mode:
            raise ValueError("source mode changed")
        digest=hashlib.sha256()
        remaining=length
        while remaining:
            block=os.read(fd,min(1024*1024,remaining))
            if not block: raise ValueError("source ended early")
            digest.update(block)
            if sink.write(block)!=len(block): raise ValueError("short image write")
            remaining-=len(block)
        if (os.read(fd,1) or digest.hexdigest()!=sha or snapshot(os.fstat(fd))!=snapshot(before)
            or snapshot(os.stat(name,dir_fd=dirfd,follow_symlinks=False))!=snapshot(before)):
            raise ValueError("source changed during packaging")
