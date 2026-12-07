"""Stage a sealed, runner-owned Hub folder archive; do not run it."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import tarfile

MIB = 1024**2

def need(ok, label):
    if not ok:
        raise ValueError(label)

def identity(s):
    return s.st_dev, s.st_ino, s.st_size, s.st_nlink, s.st_mtime_ns, s.st_ctime_ns

def digest(src):
    src.seek(0)
    h = hashlib.sha256()
    for block in iter(lambda: src.read(MIB), b''):
        h.update(block)
    src.seek(0)
    return h.hexdigest()

def member_key(m):
    name = m.name.removeprefix('./')
    if name in ('', '.') and m.type == tarfile.DIRTYPE:
        return None
    parts = tuple(name.split('/'))
    need(len(name) <= 512 and 0 < len(parts) <= 24 and
         all(p not in ('.','..') and re.fullmatch(r'[A-Za-z0-9_.@ +()-]{1,180}',p)
             for p in parts), 'noncanonical archive path')
    return parts

def stamp(m):
    return m.type, m.mode, m.offset_data, m.size

def inventory(src):
    items, size = {}, 0
    with tarfile.open(fileobj=src, mode='r:gz') as z:
        for m in z:
            key = member_key(m)
            if key is None:
                continue
            need(key not in items and len(items)<4096, 'duplicate or excessive members')
            need(m.type in (tarfile.REGTYPE,tarfile.AREGTYPE,tarfile.DIRTYPE) and
                 not m.issparse() and 0 <= m.size <= 350*MIB and
                 (m.isfile() or m.size==0), 'unsupported member type or size')
            size += m.size
            need(size <= 1024*MIB, 'unpacked size exceeds maximum')
            items[key]=m
    for key in items:
        need(all(key[:i] not in items or items[key[:i]].isdir()
                 for i in range(1,len(key))), 'file used as directory')
    def regular(key, executable=False):
        m=items.get(key)
        return m and m.isfile() and m.size>0 and (not executable or m.mode & stat.S_IXUSR)
    roots=[k[:-1] for k in items if k[-1]=='AppRun' and regular(k,True) and
           regular(k[:-1]+('diagnostic-hub',),True) and regular(k[:-1]+('resources','app.asar'))]
    need(len(roots)==1 and len(roots[0])<=1, 'expected one executable Hub package root')
    root=roots[0]
    need(all(k[:len(root)]==root for k in items), 'member outside Hub package root')
    return items,root

def stage(asset, expected, dest):
    need(re.fullmatch(r'[a-f0-9]{64}',expected), 'invalid expected digest')
    asset,dest=Path(asset),Path(dest)
    need(dest.is_absolute() and dest.parent.resolve(strict=True)==dest.parent,'noncanonical destination')
    parent=dest.parent.stat()
    need(parent.st_uid==os.getuid() and parent.st_mode & 0o077 == 0,'destination parent is not private')
    with os.fdopen(os.open(asset,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as src:
        source=os.fstat(src.fileno())
        need(stat.S_ISREG(source.st_mode) and source.st_nlink==1 and
             0<source.st_size<=400*MIB,'invalid compressed archive')
        need(digest(src)==expected,'archive digest mismatch')
        items,root=inventory(src)
        need(identity(os.fstat(src.fileno()))==identity(source),'archive changed during scan')
        dest.mkdir(mode=0o700)
        src.seek(0)
        with tarfile.open(fileobj=src,mode='r:gz') as z:
            for m in z:
                key=member_key(m)
                if key is None:
                    continue
                need(stamp(m)==stamp(items.pop(key)),'archive member changed')
                out=dest.joinpath(*key)
                if m.isdir():
                    out.mkdir(mode=0o700,parents=True,exist_ok=True)
                    continue
                out.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                with z.extractfile(m) as reader, out.open('xb') as target:
                    left=m.size
                    while left:
                        data=reader.read(min(MIB,left))
                        need(data,'truncated member')
                        target.write(data)
                        left-=len(data)
                out.chmod(0o700 if m.mode & stat.S_IXUSR else 0o600)
        need(not items and digest(src)==expected and identity(os.fstat(src.fileno()))==identity(source)
             and identity(asset.lstat())==identity(source),'archive changed during staging')
    return {'sha':expected,'folder':str(dest.joinpath(*root))}

if __name__=='__main__':
    os.umask(0o077)
    try:
        print(json.dumps(stage(*sys.argv[1:]),separators=(',',':')))
    except (OSError, ValueError, TypeError, KeyError, tarfile.TarError, EOFError) as e:
        raise SystemExit('Linux folder staging refused: '+str(e)) from None
