"""Bind the installed window identity to the frozen release and installed records."""
import hashlib
import json
import os
import re
import stat
from pathlib import Path
from verify_installed import PIN

PRODUCT = "dev.diagnostichub.desktop"
UUID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")

def unique(pairs):
    d = {}
    for k,v in pairs:
        if k in d:
            raise ValueError("duplicate metadata key")
        d[k] = v
    return d

def read_owned(fd,name,limit,uid):
    f = os.open(name,os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,dir_fd=fd)
    with os.fdopen(f,"rb") as handle:
        st = os.fstat(handle.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or st.st_uid!=uid or not (0<st.st_size<=limit):
            raise ValueError("installed metadata custody")
        data = handle.read(limit+1)
        after = os.fstat(handle.fileno())
        if len(data)!=st.st_size or (after.st_size,after.st_mtime_ns,after.st_ctime_ns)!=(st.st_size,st.st_mtime_ns,st.st_ctime_ns):
            raise ValueError("installed metadata changed")
    return data,json.loads(data,object_pairs_hook=unique)

def admit(root,descriptor,uid):
    root=Path(root)
    if not root.is_absolute() or root.resolve(strict=True)!=root or hashlib.sha256(descriptor).hexdigest()!=PIN:
        raise ValueError("absolute unaliased installed root and pinned descriptor required")
    fd=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        if os.fstat(fd).st_uid!=uid:
            raise ValueError("installed root owner")
        _,record=read_owned(fd,".diagnostic-hub-installation.json",16384,uid)
        manifest,release=read_owned(fd,".diagnostic-hub-release.json",4194304,uid)
        _,owner=read_owned(fd,".diagnostic-hub-ownership.json",16384,uid)
        if release!=json.loads(descriptor,object_pairs_hook=unique):
            raise ValueError("frozen manifest mismatch")
        identity=record.get("installationId")
        if not isinstance(identity,str) or not UUID.fullmatch(identity) or record!=dict(schemaVersion=1,product=PRODUCT,installationId=identity,manifestSHA256=hashlib.sha256(manifest).hexdigest(),profile="dedicated"):
            raise ValueError("invalid installed record")
        tx=owner.get("transactionId")
        if not isinstance(tx,str) or not UUID.fullmatch(tx) or owner!=dict(schemaVersion=1,product=PRODUCT,root=str(root),installationId=identity,transactionId=tx,options=dict(startMenu=False,desktop=False,launch=False),integrations=[]):
            raise ValueError("invalid no-menu ownership")
        return "diagnostic-hub-"+identity
    finally:
        os.close(fd)
