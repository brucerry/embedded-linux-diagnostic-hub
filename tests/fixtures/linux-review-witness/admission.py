"""Admit a same-job host installer handoff before composing the no-NIC guest."""
import argparse
import hashlib
import os
from pathlib import Path, PurePosixPath
import re
import stat

import bridge
import publish

FILES = 84
LIMIT = 350_000_000
PREFIX = bridge.ROOT
TRAILER = "TRAILER!!!"
METADATA = set(bridge.METADATA)
RECEIPT_FIELDS = {"schemaVersion","productCommit","archiveSHA256","manifestSHA256",
                  "cpioSHA256","cpioBytes","checkedFiles","uid","gid","recordSource"}

def require(ok,label):
    if not ok: raise ValueError(label)

def fixed_receipt(receipt,uid,gid,synthetic=False):
    require(type(receipt) is dict and set(receipt)==RECEIPT_FIELDS,"exact receipt schema")
    require(type(uid) is type(gid) is int and 1<=uid<2**31 and 1<=gid<2**31,"standard user identity")
    for k,v in dict(schemaVersion=1,checkedFiles=FILES,uid=uid,gid=gid).items():
        require(type(receipt[k]) is int and receipt[k]==v,"receipt count or ownership")
    require(receipt["productCommit"]==publish.PRODUCT_HEAD and receipt["archiveSHA256"]==publish.ARCHIVE
            and receipt["manifestSHA256"]==bridge.PIN,"frozen source identity")
    require(receipt["recordSource"]==("synthetic-control" if synthetic else "verified-host-installer"),"handoff source refused")
    require(type(receipt["cpioBytes"]) is int and 1<=receipt["cpioBytes"]<=LIMIT
            and type(receipt["cpioSHA256"]) is str and re.fullmatch("[a-f0-9]{64}",receipt["cpioSHA256"]),"archive identity")

def read_exact(handle,n):
    b=handle.read(n)
    require(len(b)==n,"truncated CPIO")
    return b

def pad(handle,n):
    size=(-n)%4
    require(read_exact(handle,size)==b"\0"*size,"nonzero CPIO padding")

def approved_path(name):
    if name==PREFIX: return ""
    require(name.startswith(PREFIX+"/"),"archive entry outside installed root")
    n=name[len(PREFIX)+1:]
    require(n and len(n)<1024 and all(x not in ("",".","..") for x in n.split("/")),"unsafe archive name")
    return n

def inspect(handle,descriptor,uid,gid):
    manifest=bridge.document(descriptor)
    files={row["path"]:(row["bytes"],row["sha256"]) for row in manifest["files"]}
    require(len(files)==81 and manifest["entryPoint"]=="app/diagnostic-hub","exact installed scope")
    expected=set(files)|METADATA
    dirs={""}
    for n in expected:
        dirs.update(str(p) for p in PurePosixPath(n).parents if str(p)!=".")
    seen=set(); met={}; ino=0
    while True:
        header=read_exact(handle,110)
        require(re.fullmatch(b"070701[0-9a-f]{104}",header),"unexpected CPIO header")
        fields=[int(header[i:i+8],16) for i in range(6,110,8)]
        ident,mode,u,g,links,mtime,size,dma,dmi,rma,rmi,nlen,check=fields
        ino+=1
        require(ident==ino and links==1 and (mtime,dma,dmi,rma,rmi,check)==(0,0,0,0,0,0),"unexpected CPIO field")
        require(0<nlen<=1024+len(PREFIX)+2,"name bound")
        raw=read_exact(handle,nlen)
        require(raw[-1:]==b"\0" and b"\0" not in raw[:-1],"malformed CPIO name")
        name=raw[:-1].decode("utf-8","strict")
        pad(handle,110+nlen)
        if name==TRAILER:
            require((mode,u,g,size)==(0,0,0,0) and not handle.read(1),"extra trailer or trailing data")
            break
        rel=approved_path(name)
        require(rel not in seen and seen<=expected|dirs,"duplicate or foreign installed member")
        seen.add(rel)
        require((u,g)==(uid,gid) and not mode&0o7000,"guest installed ownership or mode")
        if stat.S_ISDIR(mode):
            require(rel in dirs and size==0,"unexpected installed directory")
            continue
        require(stat.S_ISREG(mode) and rel in expected,"unexpected installed file type")
        if rel in METADATA:
            require(0<size<=(4*1024**2 if rel==bridge.RELEASE else 16384),"metadata bound")
            met[rel]=read_exact(handle,size)
        else:
            want_size,digest=files[rel]
            require(size==want_size,"unexpected installed payload size")
            if rel in {"app/AppRun","app/diagnostic-hub"}: require(mode&0o100,"launcher not executable by owner")
            h=hashlib.sha256()
            left=size
            while left:
                body=read_exact(handle,min(left,1024*1024))
                h.update(body);left-=len(body)
            require(h.hexdigest()==digest,"installed bytes changed")
        pad(handle,size)
    require(seen==expected|dirs and len(met)==3,"incomplete installed archive")
    r=bridge.document(met[bridge.RECORD]); o=bridge.document(met[bridge.OWNER]); release=met[bridge.RELEASE]
    require(bridge.document(release)==manifest,"guest descriptor mismatch")
    ident=r.get("installationId"); tx=o.get("transactionId")
    require(isinstance(ident,str) and bridge.UUID.fullmatch(ident) and isinstance(tx,str) and bridge.UUID.fullmatch(tx),"guest record identity")
    require(r==dict(schemaVersion=1,product=bridge.PRODUCT,installationId=ident,manifestSHA256=hashlib.sha256(release).hexdigest(),profile="dedicated"),"guest installation record")
    require(o==dict(schemaVersion=1,product=bridge.PRODUCT,root="/"+PREFIX,installationId=ident,transactionId=tx,
                   options=dict(startMenu=False,desktop=False,launch=False),integrations=[]),"guest ownership record")
    return len(expected)

def admit(path,receipt_path,descriptor_path,synthetic=False):
    uid,gid=os.getuid(),os.getgid()
    require(uid==os.geteuid() and gid==os.getegid(),"non-elevated admission")
    receipt=bridge.document(publish.read_owned(receipt_path,8192))
    fixed_receipt(receipt,uid,gid,synthetic)
    descriptor=publish.read_owned(descriptor_path,4*1024*1024)
    require(hashlib.sha256(descriptor).hexdigest()==bridge.PIN,"descriptor identity")
    before=bridge.regular(path,uid,gid,LIMIT)
    require(before.st_size==receipt["cpioBytes"] and stat.S_IMODE(before.st_mode)==0o600,"archive size or permission")
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        require(bridge.snapshot(os.fstat(f.fileno()))==bridge.snapshot(before),"CPIO opened differently")
        require(hashlib.file_digest(f,'sha256').hexdigest()==receipt["cpioSHA256"],"CPIO hash")
        f.seek(0)
        require(inspect(f,descriptor,uid,gid)==FILES,"installed inventory")
        require(bridge.snapshot(os.fstat(f.fileno()))==bridge.snapshot(before),"CPIO changed during read")
    return receipt

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    for arg in ("archive","receipt","descriptor"): ap.add_argument("--"+arg,type=Path,required=True)
    ap.add_argument("--synthetic-control",action="store_true")
    a=ap.parse_args()
    data=admit(a.archive,a.receipt,a.descriptor,a.synthetic_control)
    print("GUEST_SYNTHETIC_INPUT_ADMITTED" if a.synthetic_control else "GUEST_HOST_INSTALL_INPUT_ADMITTED",
          data["checkedFiles"],data["uid"],data["gid"],data["cpioSHA256"],flush=True)
