"""Offline comparison of a pinned public ZIP and its independently expanded app."""
import hashlib
import os
from pathlib import Path
import plistlib
import posixpath
import stat
import zipfile

APP="Diagnostic Hub.app"
MAX_ENTRIES=16384
MAX_BYTES=2*1024**3

def require(value, code):
    if not value:raise ValueError(code)

def component_path(name):
    p=name.rstrip("/").split("/")
    require(0<len(name)<=1024 and "\\" not in name and not any(
        v in ("",".","..") or any(ord(ch)<32 for ch in v) for v in p),"zip-path")
    return p

def inside_link(rel,target):
    require(0<len(target)<=1024 and not target.startswith("/") and "\\" not in target and
            not any(ord(c)<32 for c in target),"zip-link")
    dest=posixpath.normpath(posixpath.join(posixpath.dirname(rel),target))
    require(dest!=".." and not dest.startswith("../"),"zip-link-outside")
    return target

def from_zip(fp, expected_sha, expected_bytes):
    require(0<expected_bytes<=268435456,"zip-size")
    fp.seek(0,2)
    require(fp.tell()==expected_bytes,"zip-size")
    fp.seek(0)
    require(hashlib.file_digest(fp,"sha256").hexdigest()==expected_sha,"zip-sha")
    fp.seek(0)
    entries={}; seen=set(); directories=set(); total=0; plist=None
    with zipfile.ZipFile(fp) as archive:
        members=archive.infolist()
        require(1<=len(members)<=MAX_ENTRIES,"zip-entry-limit")
        for info in members:
            parts=component_path(info.filename)
            key="/".join(parts)
            require(key not in seen,"zip-duplicate")
            seen.add(key)
            require(parts[0] in (APP,"__MACOSX"),"zip-unexpected-root")
            if parts[0]=="__MACOSX":continue
            rel="/".join(parts[1:])
            require(rel or info.is_dir(),"zip-root")
            if info.is_dir():
                directories.add(rel)
                continue
            mode=(info.external_attr>>16)&0xffff
            require(0<=info.file_size<=MAX_BYTES-total,"zip-payload-limit")
            total+=info.file_size
            with archive.open(info,"r") as member:
                if stat.S_ISLNK(mode):
                    require(info.file_size<=1024,"zip-link-size")
                    link=inside_link(rel,member.read(1025).decode("utf-8","strict"))
                    entries[rel]=("symlink",link)
                else:
                    require(stat.S_IFMT(mode) in (0,stat.S_IFREG),"zip-member-type")
                    if rel=="Contents/Info.plist":
                        require(info.file_size<=65536,"zip-info-size")
                        raw=member.read(65537)
                        plist=plistlib.loads(raw)
                        digest=hashlib.sha256(raw).hexdigest()
                    else:
                        digest=hashlib.file_digest(member,"sha256").hexdigest()
                    entries[rel]=("file",info.file_size,digest)
    for rel in (*entries.keys(),*directories):
        parent=posixpath.dirname(rel)
        while parent:
            require(parent not in entries,"zip-nondirectory-parent")
            parent=posixpath.dirname(parent)
    require(type(plist) is dict and plist.get("CFBundleShortVersionString")=="0.5.2","zip-version")
    exe=plist.get("CFBundleExecutable")
    require(type(exe) is str and len(exe)<=128 and len(component_path(exe))==1,"zip-executable")
    require(all(entries.get(x,("absent",))[0]=="file" for x in ("Contents/MacOS/"+exe,"Contents/Resources/app.asar")),"zip-launch-members")
    return entries

def from_expanded(root):
    require(root.is_absolute() and root.resolve(strict=True)==root and root.name==APP and root.is_dir(),"expanded-root")
    out={}; total=0; count=0
    for parent,dirs,files in os.walk(root,followlinks=False):
        for name in [*dirs,*files]:
            count+=1
            require(count<=MAX_ENTRIES,"expanded-entry-limit")
            full=Path(parent)/name
            rel=full.relative_to(root).as_posix()
            info=full.lstat()
            if stat.S_ISLNK(info.st_mode):
                out[rel]=("symlink",inside_link(rel,os.readlink(full)))
            elif stat.S_ISDIR(info.st_mode):
                continue
            else:
                require(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and 0<=info.st_size<=MAX_BYTES-total,"expanded-file")
                total+=info.st_size
                def identity(x):return (x.st_dev,x.st_ino,x.st_nlink,x.st_mode,x.st_size,x.st_ctime_ns,x.st_mtime_ns)
                with os.fdopen(os.open(full,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as file:
                    require(identity(os.fstat(file.fileno()))==identity(info),"expanded-changed")
                    sha=hashlib.file_digest(file,"sha256").hexdigest()
                    require(identity(os.fstat(file.fileno()))==identity(info) and identity(full.lstat())==identity(info),"expanded-changed")
                out[rel]=("file",info.st_size,sha)
    return out

def verify_expansion(expected,bundle):
    actual=from_expanded(bundle)
    require(expected==actual,"expanded-payload-mismatch")
    return {"fileCount":sum(x[0]=="file" for x in actual.values()),
            "symlinkCount":sum(x[0]=="symlink" for x in actual.values()),
            "firstOpenQualified":False}
