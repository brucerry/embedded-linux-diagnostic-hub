"""Transfer only the verified installed tree into a fresh no-NIC test guest."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat

PIN = "989e2cc869865910f5c6a2afa9193cebb5ef6e8c20492b6bf8189bb14d29c54e"
ROOT = "home/tester/installed"
PRODUCT = "dev.diagnostichub.desktop"
RECORD = ".diagnostic-hub-installation.json"
RELEASE = ".diagnostic-hub-release.json"
OWNER = ".diagnostic-hub-ownership.json"
METADATA = (RECORD, RELEASE, OWNER)
UUID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")

def require(test, msg):
    if not test:
        raise ValueError(msg)

def no_duplicates(pairs):
    rows = {}
    for k,v in pairs:
        require(k not in rows, "duplicate JSON key")
        rows[k]=v
    return rows

def document(raw):
    return json.loads(raw,object_pairs_hook=no_duplicates)

def snapshot(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)

def regular(path,uid,gid,limit):
    st=path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and st.st_uid==uid and st.st_gid==gid
            and st.st_mode & 0o7000==0 and 0<=st.st_size<=limit,"unexpected file identity or mode")
    return st

def metadata(root,uid,gid,desc):
    result={}
    for name in METADATA:
        limit=4*1024**2 if name==RELEASE else 16384
        path=root/name
        before=regular(path,uid,gid,limit)
        with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
            require(snapshot(os.fstat(f.fileno()))==snapshot(before),"metadata open changed")
            data=f.read(limit+1)
            require(len(data)==before.st_size and snapshot(os.fstat(f.fileno()))==snapshot(before),"metadata changed")
        result[name] = (data, document(data))
    r=result[RECORD][1]
    m,release=result[RELEASE]
    o=result[OWNER][1]
    i=r.get("installationId"); tx=o.get("transactionId")
    require(release==desc,"release descriptor differs")
    require(isinstance(i,str) and UUID.fullmatch(i) and isinstance(tx,str) and UUID.fullmatch(tx),"installation UUID")
    require(r==dict(schemaVersion=1,product=PRODUCT,installationId=i,manifestSHA256=hashlib.sha256(m).hexdigest(),profile="dedicated"),"installation record")
    require(o==dict(schemaVersion=1,product=PRODUCT,root="/"+ROOT,installationId=i,transactionId=tx,
                    options=dict(startMenu=False,desktop=False,launch=False),integrations=[]),"root or no-menu selection differs")
    return {k:v[0] for k,v in result.items()}

def header(out,ino,name,mode,uid,gid,size):
    n=name.encode("utf-8")+b"\0"
    row=(ino,mode,uid,gid,1,0,size,0,0,0,0,len(n),0)
    prefix=b"070701"+''.join(f"{x:08x}" for x in row).encode()+n
    out.write(prefix+b"\0"*((-len(prefix))%4))

def exact_copy(root,descriptor,out):
    root=Path(root); out=Path(out)
    u,g=os.getuid(),os.getgid()
    require(u==os.geteuid()!=0 and g==os.getegid() and u<2**31 and g<2**31,"standard account")
    require(root.is_absolute() and root.resolve(strict=True)==root and out.is_absolute() and not out.is_relative_to(root),"fixture paths")
    root_st=root.lstat()
    require(stat.S_ISDIR(root_st.st_mode) and root_st.st_uid==u and root_st.st_gid==g,"installed root custody")
    require(hashlib.sha256(descriptor).hexdigest()==PIN,"descriptor fingerprint")
    desc=document(descriptor)
    rows=desc["files"]; files={}
    require(len(rows)==81 and desc["entryPoint"]=="app/diagnostic-hub","payload scope")
    for r in rows:
        n=r["path"]
        require(n.startswith("app/") and len(n)<1024 and all(x not in ("",".","..") for x in n.split("/"))
                and n not in files and r["kind"]=="file","file path")
        files[n]=(r["bytes"],r["sha256"])
    for k,v in metadata(root,u,g,desc).items():
        files[k]=(len(v),hashlib.sha256(v).hexdigest())
    dirs={""}
    for n in files:
        dirs.update(str(p) for p in PurePosixPath(n).parents if str(p)!=".")
    seen=set()
    for parent,names,leafs in os.walk(root,followlinks=False):
        for n in names+leafs:
            p=Path(parent)/n
            relative=p.relative_to(root).as_posix()
            st=p.lstat()
            if relative in dirs:
                require(stat.S_ISDIR(st.st_mode) and st.st_uid==u and st.st_gid==g
                        and st.st_mode & 0o7000==0,"unexpected directory identity or mode")
            else:
                require(relative in files,"extra installed member")
                regular(p,u,g,files[relative][0])
            seen.add(relative)
    require(seen==(dirs-{""})|files.keys(),"missing installed member")
    with out.open("xb") as f:
        i=1
        for n in sorted(dirs,key=lambda n:(n.count("/"),n)):
            p=root/n
            st=p.lstat()
            require(stat.S_ISDIR(st.st_mode) and st.st_uid==u and st.st_gid==g,"directory changed")
            header(f,i,ROOT+("/"+n if n else ""),st.st_mode,u,g,0); i+=1
        for n,(size,sha) in sorted(files.items()):
            p=root/n; st=regular(p,u,g,size)
            require(st.st_size==size,"size mismatch")
            header(f,i,ROOT+"/"+n,st.st_mode,u,g,size); i+=1
            h=hashlib.sha256()
            with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as return_file:
                require(snapshot(os.fstat(return_file.fileno()))==snapshot(st),"file open changed")
                for block in iter(lambda:return_file.read(1<<20),b""):
                    h.update(block);f.write(block)
                require(snapshot(os.fstat(return_file.fileno()))==snapshot(st),"file changed")
            require(h.hexdigest()==sha,"file digest mismatch")
            f.write(b"\0"*((-size)%4))
        require(snapshot(root.lstat())==snapshot(root_st),"root changed")
        header(f,i,"TRAILER!!!",0,0,0,0)
        f.flush()
        os.fsync(f.fileno())
    return len(files),u,g
