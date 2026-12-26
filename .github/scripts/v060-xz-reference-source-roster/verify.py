"""Exact selected official XZ Git source observation; no configure or build."""
import hashlib
import json
import os
import re
import stat

ACTIVE = True
COMMIT = "4ff438ec456af147cd881dc2e168c7d555ef5b51"
TREE = "c3837eeac0fd2f123a938737874e61d4aea925c9"
ROSTER_SHA = "696598cba3fc69ae944aaa907b01c30b2a63fc70e40fe8159e964f7120dd9454"
ROSTER_SIZE = 15602
TOTAL = 1028249
COUNT = 127
DIRFLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
FILEFLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK
class Refusal(Exception):
    pass
def need(ok, phase):
    if not ok:
        raise Refusal(phase)
def stamp(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,
            s.st_mtime_ns,s.st_ctime_ns)
def physical(s):
    return (s.st_dev,s.st_ino)
def exact_pairs(pairs):
    d={}
    for k,v in pairs:
        need(k not in d,"roster-duplicate-key")
        d[k]=v
    return d
def load_roster(raw):
    need(type(raw) is bytes and len(raw)==ROSTER_SIZE and
         hashlib.sha256(raw).hexdigest()==ROSTER_SHA,"roster-pin")
    q=json.loads(raw.decode("ascii"),object_pairs_hook=exact_pairs)
    need(type(q) is dict and set(q)=={"version","commit","tree","count","totalBytes","files"}
         and q["version"]==1 and q["commit"]==COMMIT and q["tree"]==TREE
         and q["count"]==COUNT and q["totalBytes"]==TOTAL,"roster-shape")
    rows=q["files"]
    need(type(rows) is list and len(rows)==COUNT,"roster-count")
    paths=set();folded=set();ids=set();total=0;last=""
    for e in rows:
        need(type(e) is dict and set(e)=={"path","bytes","git","mode"},"row-shape")
        p=e["path"];n=e["bytes"];g=e["git"]
        need(type(p) is str and len(p)<=160 and
             bool(re.fullmatch(r"[A-Za-z0-9_./-]+",p)) and
             all(v not in ("",".","..") for v in p.split("/"))
             and (p=="CMakeLists.txt" or p.startswith(("cmake/","src/common/","src/liblzma/"))),
             "row-path")
        need(p>last and p not in paths and p.casefold() not in folded and
             type(g) is str and bool(re.fullmatch(r"[0-9a-f]{40}",g)) and g not in ids
             and type(n) is int and 0<n<=100000 and e["mode"]=="100644","row-identity")
        paths.add(p);folded.add(p.casefold());ids.add(g);last=p;total+=n
        need(total<=TOTAL,"row-total")
    need(total==TOTAL and sum(e["path"].endswith(".c") for e in rows)==37
         and sum(e["path"].endswith(".h") for e in rows)==80
         and sum(e["path"].startswith("cmake/") for e in rows)==8,"role-counts")
    return rows
def valid_dir(s,owner=False):
    need(stat.S_ISDIR(s.st_mode) and (s.st_mode & 0o7022)==0
         and s.st_uid in (0,os.getuid()),"directory-shape")
    if owner:
        need(s.st_uid==os.getuid(),"directory-owner")
def open_absolute_dir(p):
    need(type(p) is str and len(p)<=512 and p.startswith("/") and
         os.path.normpath(p)==p and all(v not in ("",".","..") for v in p.split("/")[1:]),
         "absolute-root")
    fd=os.open("/",DIRFLAGS)
    try:
        valid_dir(os.fstat(fd))
        for n in p.split("/")[1:]:
            new=os.open(n,DIRFLAGS,dir_fd=fd)
            try:
                valid_dir(os.fstat(new))
                need(stamp(os.stat(n,dir_fd=fd,follow_symlinks=False))==
                     stamp(os.fstat(new)),"absolute-named")
            except BaseException:
                os.close(new)
                raise
            try:
                os.close(fd)
            except BaseException:
                os.close(new)
                raise
            fd=new
        valid_dir(os.fstat(fd),True)
        return fd
    except BaseException:
        os.close(fd)
        raise
def valid_file(s,expected,device):
    need(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid()
         and s.st_dev==device and s.st_nlink==1 and s.st_size==expected
         and (s.st_mode & 0o7133)==0,"regular-file")
def read_exact(fd,n):
    os.lseek(fd,0,os.SEEK_SET)
    out=bytearray()
    while len(out)<n:
        part=os.read(fd,min(16384,n-len(out)))
        need(bool(part),"short-read");out.extend(part)
    need(os.read(fd,1)==b"","sentinel")
    return bytes(out)
def digest_row(fd,n,g):
    b=read_exact(fd,n)
    actual=hashlib.sha1(("blob "+str(n)+"\x00").encode("ascii")+b).hexdigest()
    need(actual==g,"git-blob")
    return hashlib.sha256(b).hexdigest()
def verify(upstream,raw_roster):
    need(ACTIVE,"dormant")
    rows=load_roster(raw_roster)
    need(os.name=="posix" and os.getuid()!=0,"runner-owner")
    held=[];dirs={};files=[];phys=set()
    root=None
    try:
        root=open_absolute_dir(upstream);held.append(root)
        rs=os.fstat(root);device=rs.st_dev
        dirs[""]=(root,stamp(rs),None,"");phys.add(physical(rs))
        def directory(p):
            if p in dirs:return dirs[p][0]
            parent,name=p.rsplit("/",1) if "/" in p else ("",p)
            d=directory(parent)
            fd=os.open(name,DIRFLAGS,dir_fd=d);held.append(fd)
            s=os.fstat(fd);valid_dir(s,True)
            need(s.st_dev==device and physical(s) not in phys and
                 stamp(s)==stamp(os.stat(name,dir_fd=d,follow_symlinks=False)),
                 "directory-identity")
            phys.add(physical(s));dirs[p]=(fd,stamp(s),d,name)
            return fd
        def open_file(p,n):
            parent,name=p.rsplit("/",1) if "/" in p else ("",p)
            d=directory(parent);fd=os.open(name,FILEFLAGS,dir_fd=d);held.append(fd)
            s=os.fstat(fd);valid_file(s,n,device)
            need(physical(s) not in phys and
                 stamp(s)==stamp(os.stat(name,dir_fd=d,follow_symlinks=False)),
                 "file-identity")
            phys.add(physical(s))
            return fd,stamp(s),d,name
        # Exact detached HEAD observation only, not an independent Git-signature claim.
        head,hs,hd,hn=open_file(".git/HEAD",41)
        need(read_exact(head,41)==(COMMIT+"\n").encode("ascii") and
             hs==stamp(os.fstat(head)),"detached-head")
        aggregate=hashlib.sha256()
        for e in rows:
            fd,fs,d,n=open_file(e["path"],e["bytes"])
            sha=digest_row(fd,e["bytes"],e["git"])
            need(fs==stamp(os.fstat(fd)) and fs==stamp(os.stat(n,dir_fd=d,follow_symlinks=False)),
                 "read-identity")
            files.append((e,fd,fs,d,n,sha))
            aggregate.update((e["path"]+"\x00"+str(e["bytes"])+"\x00"+
                              e["git"]+"\x00"+sha+"\n").encode("ascii"))
        need(len(files)==COUNT,"selected-closure")
        for p,(fd,ds,d,n) in dirs.items():
            need(ds==stamp(os.fstat(fd)),"directory-recheck")
            if d is not None:
                need(ds==stamp(os.stat(n,dir_fd=d,follow_symlinks=False)),"directory-reopen")
        fresh=open_absolute_dir(upstream);held.append(fresh)
        need(stamp(os.fstat(fresh))==dirs[""][1],"root-reopen")
        need(hs==stamp(os.fstat(head))==stamp(os.stat(hn,dir_fd=hd,follow_symlinks=False))
             and read_exact(head,41)==(COMMIT+"\n").encode("ascii")
             and hs==stamp(os.fstat(head)),"head-recheck")
        for e,fd,fs,d,n,sha in files:
            need(fs==stamp(os.fstat(fd))==stamp(os.stat(n,dir_fd=d,follow_symlinks=False))
                 and digest_row(fd,e["bytes"],e["git"])==sha
                 and fs==stamp(os.fstat(fd))==stamp(os.stat(n,dir_fd=d,follow_symlinks=False)),
                 "file-recheck")
        for p,(fd,ds,d,n) in dirs.items():
            need(ds==stamp(os.fstat(fd)) and
                 (d is None or ds==stamp(os.stat(n,dir_fd=d,follow_symlinks=False))),
                 "directory-final")
        receipt={"commit":COMMIT,"tree":TREE,"selected":COUNT,"bytes":TOTAL,
                 "selectedAggregateSHA256":aggregate.hexdigest(),"gitHashesExact":True,
                 "physicalDedup":True,"heldRecheck":True,"detachedHead":True,
                 "effectivePreprocessorClosure":False,"toolchainProvenance":False,
                 "configure":False,"compile":False,"fixture":False,"release":False}
    finally:
        ok=True
        for fd in reversed(held):
            try:
                os.close(fd)
            except OSError:
                ok=False
        need(ok,"close")
    return receipt
