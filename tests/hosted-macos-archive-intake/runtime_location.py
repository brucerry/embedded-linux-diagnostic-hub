"""Classify already verified runtime location without exposing a path or changing policy."""
import os
import re
from pathlib import PurePosixPath

TRANSLOCATED=re.compile(r"/(?:private/)?var/folders/[A-Za-z0-9_+-]{1,8}/"
    r"[A-Za-z0-9_+-]{1,128}/T/AppTranslocation/"
    r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/d")

def classify(extracted,actual,statvfs=os.statvfs):
    expected, runtime=PurePosixPath(extracted), PurePosixPath(actual)
    if not all(p.is_absolute() and ".." not in p.parts for p in (expected,runtime)):
        return {"class":"unavailable","filesystem":"unavailable"}
    if runtime.name!="Diagnostic Hub.app" or expected.name!=runtime.name:
        return {"class":"unavailable","filesystem":"unavailable"}
    where=("extracted-path" if expected==runtime else
           "translocation-shaped-path" if TRANSLOCATED.fullmatch(str(runtime.parent))
           else "other-runtime-path")
    fs="unavailable"
    flag=getattr(os,"ST_RDONLY",None)
    if isinstance(flag,int) and flag:
        try:
            fs="read-only" if statvfs(str(runtime)).f_flag&flag else "writable-mount"
        except (OSError,ValueError):
            pass
    return {"class":where,"filesystem":fs}
