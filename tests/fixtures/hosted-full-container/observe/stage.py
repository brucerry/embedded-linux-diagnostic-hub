"""Validate a private disposable packing stage; then set approved metadata."""
import hashlib, os, re, stat, sys, datetime, pathlib
from collections import Counter

ROOT=b"squashfs-root"
HERE=pathlib.Path(__file__).resolve().parent
def sealed(name,digest):
    with (HERE/name).open("rb") as f:
        raw=f.read(32769)
    if len(raw)>32768 or hashlib.sha256(raw).hexdigest()!=digest:
        raise ValueError("unapproved reference")
    return raw.splitlines()
def metadata():
    rows={}
    for line in sealed("packed-reference.txt","4bb0e01998142e07d0b79d7030832f631d6878e90a4544bd064d7acb4a0fee86"):
        m=re.fullmatch(rb"([dl-][rwx-]{9}) +0/0 +(\d+) +(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) +(squashfs-root(?:/[^\x00-\x1f]*)?)",line)
        if not m: raise ValueError("reference row")
        mode,size,date,rest=m.groups()
        name,sep,target=rest.partition(b" -> ") if mode[:1]==b'l' else (rest,b'',b'')
        parts=tuple(name.split(b'/')[1:])
        if any(not re.fullmatch(rb"[A-Za-z0-9._-]+",p) or p in (b".",b"..") for p in parts):
            raise ValueError("reference pathname")
        if parts in rows or (mode.startswith(b'l') and (not sep or not target or target.startswith(b'/'))):
            raise ValueError("reference duplicate/link")
        stamp=int(datetime.datetime.fromisoformat(date.decode("ascii")).replace(tzinfo=datetime.timezone.utc).timestamp())
        if stamp not in (1797378940,1797378941,1797378943): raise ValueError("reference time")
        bits=sum(1<<(8-i) for i,c in enumerate(mode[1:]) if c!=45)
        rows[parts]=(mode[:1],int(size),stamp,target,bits)
    if len(rows)!=105 or rows[()][0]!=b'd': raise ValueError("reference inventory")
    return rows
def content(rows):
    manifest={}
    for ln in sealed("packed-content.sha256","78f39a9549c626734092b7a9e9f537dbbf9bb218272b9b9e0bcebc2a3ea75ae3"):
        digest,delim,name=ln.partition(b"  ")
        key=tuple(name.split(b'/'))
        if not delim or len(digest)!=64 or key in manifest:raise ValueError("content reference")
        manifest[key]=digest
    if len(manifest)!=87 or set(manifest)!={k for k,v in rows.items() if v[0]==b'-'}:raise ValueError("content inventory")
    return manifest
def ident(s):return s.st_dev,s.st_ino,s.st_mode,s.st_ctime_ns,s.st_size,s.st_nlink
def process(root, rows, manifest, apply):
    seen=set(); budget=0; flags=os.O_DIRECTORY|os.O_NOFOLLOW|os.O_RDONLY
    fs=os.open(root,flags); stack=[(fs,())]
    try:
        while stack:
            fd,dirpath=stack.pop()
            try:
                r=rows.get(dirpath)
                if not r or r[0]!=b'd' or dirpath in seen:raise ValueError("directory not admitted")
                seen.add(dirpath)
                for name in os.listdir(fd):
                    name=os.fsencode(name); p=dirpath+(name,)
                    if len(p)>10 or p not in rows or p in seen: raise ValueError("extra or duplicate path")
                    typ,size,t,target,mode=rows[p]; s=os.stat(name,dir_fd=fd,follow_symlinks=False)
                    if stat.S_ISDIR(s.st_mode) and typ==b'd':
                        if len(stack)>105: raise ValueError("depth")
                        stack.append((os.open(name,flags,dir_fd=fd),p));continue
                    seen.add(p)
                    if stat.S_ISLNK(s.st_mode) and typ==b'l':
                        if os.readlink(name,dir_fd=fd)!=target or s.st_size!=size:raise ValueError("link mismatch")
                        if apply:os.utime(name,(t,t),dir_fd=fd,follow_symlinks=False)
                    elif stat.S_ISREG(s.st_mode) and typ==b'-':
                        budget+=size
                        if s.st_size!=size or s.st_nlink!=1 or budget>384*1024*1024 or s.st_mode&0o7000:raise ValueError("file attributes")
                        leaf=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=fd)
                        with os.fdopen(leaf,"rb") as f:
                            if ident(os.fstat(f.fileno()))!=ident(s):raise ValueError("changed path")
                            if not apply:
                                h=hashlib.sha256()
                                for part in iter(lambda:f.read(1024*1024),b""):h.update(part)
                                if ident(os.fstat(f.fileno()))!=ident(s) or h.hexdigest().encode()!=manifest[p]:raise ValueError("file hash")
                            else:os.fchmod(f.fileno(),mode);os.utime(f.fileno(),(t,t))
                    else:raise ValueError("wrong kind")
                if apply:os.fchmod(fd,r[4]);os.utime(fd,(r[2],r[2]))
            finally:os.close(fd)
        if seen!=rows.keys() or budget!=343147759:raise ValueError("missing paths or wrong count")
    finally:
        for fd,_ in stack:os.close(fd)
if __name__=="__main__":
    root=pathlib.Path(sys.argv[1])
    if root.name!="stage" or root.resolve()!=root or root.parent.stat().st_uid!=os.getuid() or stat.S_IMODE(root.parent.stat().st_mode)!=0o700:
        raise ValueError("private stage required")
    rows=metadata(); manifest=content(rows)
    process(root,rows,manifest,False)
    if sys.argv[2:]==["apply"]:
        process(root,rows,manifest,True)
    elif sys.argv[2:]:
        raise ValueError("unknown mode")
    print(f"packed-stage-admitted entries={len(rows)} file-hashes={len(manifest)}")
