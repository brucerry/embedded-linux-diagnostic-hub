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
