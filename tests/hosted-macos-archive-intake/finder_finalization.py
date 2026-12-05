"""Narrow finalization for the hosted diagnostic's own retired temporary root."""
import os
import stat
from pathlib import Path

SIDE=".DS_Store"
MAGIC=bytes.fromhex("0000000142756431")
DIR_FLAGS=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_NONBLOCK
FILE_FLAGS=os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK

def identity(st):
    return st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns

def only_sidecar(fd):
    with os.scandir(fd) as entries:
        first=next(entries,None)
        return first is not None and first.name==SIDE and next(entries,None) is None

def finish(root, runner_root, original_identity):
    """Never recurse, follow links, remove unknown content or retry on reappearance."""
    root,parent=Path(root),Path(runner_root)
    if (not root.is_absolute() or root.parent!=parent
        or not root.name.startswith("hub-local-archive-browser-")
        or not original_identity):
        return False
    try:
        if parent.resolve(strict=True)!=parent:
            return False
        with_fd=os.open(parent,DIR_FLAGS)
        try:
            fd=os.open(root.name,DIR_FLAGS,dir_fd=with_fd)
            try:
                st=os.fstat(fd)
                same_dir=lambda: (lambda s: (s.st_dev,s.st_ino)==original_identity)(
                    os.stat(root.name,dir_fd=with_fd,follow_symlinks=False))
                if ((st.st_dev,st.st_ino)!=original_identity or st.st_uid!=os.getuid()
                    or st.st_mode&0o077 or not same_dir() or not only_sidecar(fd)):
                    return False
                x=os.stat(SIDE,dir_fd=fd,follow_symlinks=False)
                if (not stat.S_ISREG(x.st_mode) or x.st_uid!=os.getuid() or x.st_nlink!=1
                    or stat.S_IMODE(x.st_mode)&0o7133 or not 36<=x.st_size<=1048576):
                    return False
                side=os.open(SIDE,FILE_FLAGS,dir_fd=fd)
                try:
                    if (identity(x)!=identity(os.fstat(side)) or os.read(side,8)!=MAGIC
                        or identity(x)!=identity(os.fstat(side))
                        or not only_sidecar(fd) or not same_dir()
                        or identity(x)!=identity(os.stat(SIDE,dir_fd=fd,follow_symlinks=False))):
                        return False
                    os.unlink(SIDE,dir_fd=fd)
                finally:
                    os.close(side)
                if not same_dir():
                    return False
                os.rmdir(root.name,dir_fd=with_fd)
                return True
            finally:
                os.close(fd)
        finally:
            os.close(with_fd)
    except (OSError,ValueError,NotImplementedError):
        return False
