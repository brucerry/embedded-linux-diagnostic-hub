"""Project only allowlisted cleanup error classes from a runner-private tree."""
import errno
from pathlib import PurePosixPath
ALLOWED={errno.EBUSY:"busy",errno.ENOTEMPTY:"not-empty",errno.ENOENT:"not-found",
         errno.EACCES:"access-denied",errno.EPERM:"permission-denied",
         errno.EIO:"io-error",errno.EROFS:"read-only",errno.ENOSPC:"no-space"}

def project(error,owned):
    if not isinstance(error,OSError):
        return {"errnoClass":"not-os-error","locationClass":"unavailable"}
    system=ALLOWED.get(error.errno,"other-os-error")
    raw=getattr(error,"filename",None)
    where="unavailable"
    if isinstance(raw,str) and 0<len(raw)<=4096:
        root=PurePosixPath(owned)
        reported=PurePosixPath(raw)
        if root.is_absolute() and reported.is_absolute() and ".." not in reported.parts and ".." not in root.parts:
            if reported==root: where="disposable-root"
            elif reported.is_relative_to(root):
                tail=reported.relative_to(root).parts
                if tail[0]=="downloads":where="download-tree"
                elif tail[0]=="profile":where="browser-profile"
                else:where="other-owned-entry"
            else: where="outside-owned-tree"
        elif raw and "/" not in raw and raw not in (".",".."):
            where="relative-entry-unattributable"
    return {"errnoClass":system,"locationClass":where}

def residual_root(owned):
    """After ENOTEMPTY, observe only the first 32 entries of the owned root."""
    import os
    import stat
    from pathlib import Path
    p=Path(owned)
    result={"status":"unavailable"}
    if not p.is_absolute() or not p.name.startswith("hub-local-archive-browser-"):
        return result
    try:
        if p.resolve(strict=True)!=p:return result
        fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_NONBLOCK)
        try:
            before=os.fstat(fd)
            if before.st_uid!=os.getuid() or before.st_mode&0o077:return result
            counts={}
            with os.scandir(fd) as rows:
                for n,row in enumerate(rows):
                    if n>=32:
                        return {"status":"too-many-entries"}
                    name=row.name
                    group=("download-tree" if name=="downloads" else "browser-profile" if name=="profile"
                        else "finder-metadata" if name==".DS_Store" else "other")
                    mode=row.stat(follow_symlinks=False).st_mode
                    kind=("directory" if stat.S_ISDIR(mode) else "file" if stat.S_ISREG(mode)
                          else "symlink" if stat.S_ISLNK(mode) else "other")
                    key=group+":"+kind
                    counts[key]=counts.get(key,0)+1
            after=p.lstat()
            if (before.st_dev,before.st_ino)!=(after.st_dev,after.st_ino):return result
            return {"status":"observed","entryTypes":counts}
        finally:os.close(fd)
    except (OSError,ValueError,NotImplementedError):
        return result
