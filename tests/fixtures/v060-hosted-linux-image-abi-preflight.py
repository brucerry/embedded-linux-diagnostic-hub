#!/usr/bin/python3
"""Dormant isolated hosted ABI and first XKB parent metadata only."""
import ctypes
import hashlib
import json
import os
import re
import stat
import sys
import time

ACTIVE = True
PARTS = ("usr","share","X11","xkb","rules")
END = time.monotonic() + 110
STAGE = "admission"
ROLE = "none"
DETAIL = "none"

def need(ok):
    if not ok:
        raise ValueError(STAGE)

def stamp(s):
    return (s.st_dev,s.st_ino,s.st_uid,s.st_gid,s.st_mode,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)

def protected(s):
    return s.st_uid == 0 and not s.st_mode & 0o022

def xkb_parent_observe():
    # Only the five fixed parents of the earlier xkb-rules role.
    # No leaf, target, directory scan, file bytes, package tool, or policy.
    global DETAIL
    fds=[]
    def readback():
        global DETAIL
        DETAIL="prior-parent-readback"
        for i,(fd,base) in enumerate(fds):
            need(time.monotonic()<END)
            held=os.fstat(fd)
            need(stat.S_ISDIR(held.st_mode) and protected(held) and stamp(held)==stamp(base))
            if i==0:
                named=os.lstat("/")
            else:
                named=os.stat(PARTS[i-1],dir_fd=fds[i-1][0],follow_symlinks=False)
            need(stamp(named)==stamp(held))
    try:
        DETAIL="root-open"
        fd=os.open("/",os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW)
        try:
            base=os.fstat(fd)
        except BaseException:
            os.close(fd)
            raise
        fds.append((fd,base))
        readback()
        for i,name in enumerate(PARTS):
            readback()
            need(time.monotonic()<END)
            parent=fds[-1][0]
            DETAIL="fixed-parent-open"
            try:
                nextfd=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW,dir_fd=parent)
            except FileNotFoundError:
                readback()
                DETAIL="fixed-parent-absence"
                try:
                    os.stat(name,dir_fd=parent,follow_symlinks=False)
                except FileNotFoundError:
                    return {"status":"parent-absent","parentIndex":i+1,"priorProtectedCount":i+1,"classification":None,"namedParity":True}
                need(False)
            try:
                DETAIL="fixed-parent-fstat"
                x=os.fstat(nextfd)
                need(stat.S_ISDIR(x.st_mode))
                readback()
                DETAIL="fixed-parent-entry-parity"
                # Only look up the directory entry in its already accepted
                # parent; never inspect a child of the refused directory.
                named=os.stat(name,dir_fd=parent,follow_symlinks=False)
                need(stamp(named)==stamp(x) and stamp(os.fstat(nextfd))==stamp(x))
                if not protected(x):
                    cls={"ownerClass":"root" if x.st_uid==0 else ("current" if x.st_uid==os.geteuid() else "other"),
                         "groupWritable":bool(x.st_mode&0o020),"otherWritable":bool(x.st_mode&0o002),
                         "directory":True,"modeProtected":False}
                    need(cls["ownerClass"]!="root" or cls["groupWritable"] or cls["otherWritable"])
                    return {"status":"parent-protected-refused","parentIndex":i+1,"priorProtectedCount":i+1,"classification":cls,"namedParity":True}
                fds.append((nextfd,x))
                nextfd=None
            finally:
                if nextfd is not None:
                    os.close(nextfd)
        readback()
        return {"status":"all-fixed-parents-protected","parentIndex":None,"priorProtectedCount":6,"classification":None,"namedParity":True}
    finally:
        for fd,_ in reversed(fds):
            os.close(fd)

def summary(raw):
    # Public finite diagnostic summary only; one file owned by this hosted step.
    # This is platform presentation, not an attestation or proof of public retrieval.
    temp=os.environ.get("RUNNER_TEMP","")
    path=os.environ.get("GITHUB_STEP_SUMMARY","")
    need(temp in ("/home/runner/work/_temp","/home/runner/_layout/_work/_temp") and os.path.dirname(path)==temp+"/_runner_file_commands")
    need(bool(re.fullmatch(r"step_summary_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",os.path.basename(path))))
    uid=os.geteuid()
    parent=os.path.dirname(path)
    # No aliases: all existing known parent components must be real directories.
    p="/"
    for part in parent.split("/")[1:]:
        p=os.path.join(p,part)
        a=os.lstat(p)
        need(stat.S_ISDIR(a.st_mode) and a.st_uid in (0,uid) and not a.st_mode&0o022)
    s=os.lstat(path)
    need(stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and s.st_size==0 and not s.st_mode&0o022)
    digest=hashlib.sha256(raw.encode("ascii")).hexdigest()
    data=("HUB_HOSTED_LINUX_PREFLIGHT\n\nsha256="+digest+" bytes="+str(len(raw))+"\n\n```json\n"+raw+"\n```\n").encode("ascii")
    need(len(data)<=16512)
    fd=os.open(path,os.O_RDWR|os.O_APPEND|os.O_CLOEXEC|os.O_NOFOLLOW)
    try:
        need(stamp(os.fstat(fd))==stamp(s) and stamp(os.lstat(path))==stamp(s))
        need(os.write(fd,data)==len(data))
        now=os.fstat(fd)
        need(now.st_size==len(data) and (now.st_dev,now.st_ino,now.st_uid,now.st_gid,now.st_mode,now.st_nlink)==(s.st_dev,s.st_ino,s.st_uid,s.st_gid,s.st_mode,s.st_nlink))
        need(os.pread(fd,len(data)+1,0)==data and stamp(os.lstat(path))==stamp(now))
    finally:
        os.close(fd)

def main():
    global STAGE,ROLE,DETAIL
    need(ACTIVE and len(sys.argv)==1 and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid())
    need(os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64")
    need(os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("GITHUB_ACTOR")=="brucerry")
    im=os.environ.get("ImageOS","")
    ver=os.environ.get("ImageVersion","")
    need(im=="ubuntu24" and re.fullmatch(r"[0-9]{8}\.[0-9]{1,5}\.[0-9]{1,5}",ver))
    u=os.uname()
    need(u.sysname=="Linux" and u.machine=="x86_64" and re.fullmatch(r"[A-Za-z0-9.+_-]{1,100}",u.release))
    STAGE="abi-query"
    # x86-64 landlock_create_ruleset(NULL,0,LANDLOCK_CREATE_RULESET_VERSION).
    # This queries ABI only, creates no FD, ruleset or policy.
    need(ctypes.sizeof(ctypes.c_void_p)==8 and ctypes.sizeof(ctypes.c_long)==8)
    libc=ctypes.CDLL(None,use_errno=True)
    libc.syscall.restype=ctypes.c_long
    ctypes.set_errno(0)
    ret=libc.syscall(ctypes.c_long(444),ctypes.c_void_p(None),ctypes.c_size_t(0),ctypes.c_uint(1))
    err=ctypes.get_errno()
    if ret==-1:
        need(err in (38,95,1,13,22))
        abi={"status":"unavailable-or-denied","errno":err,"version":None,"abi9OrLater":False}
    else:
        need(1<=ret<=1024 and err==0)
        abi={"status":"version-observed","errno":0,"version":ret,"abi9OrLater":ret>=9}
    STAGE="fixed-parent-observation"
    ROLE="xkb-rules-parent-only"
    DETAIL="none"
    parent=xkb_parent_observe()
    receipt={"schema":1,"kind":"hosted-linux-abi-and-xkb-parent-metadata-only","imageOS":im,"imageVersion":ver,
      "kernel":u.release,"architecture":u.machine,"abi":abi,"xkbParent":parent,
      "metadataQualified":False,"leafRead":False,"packageQueryPerformed":False,
      "signedPackageVerified":False,"runnerImageCryptographicProvenanceVerified":False,
      "policyCreated":False,"namespaceChanged":False,"socketCreated":False,"appExecuted":False,
      "displayStarted":False,"closureQualified":False,"releaseAcceptance":False}
    raw=json.dumps(receipt,sort_keys=True,separators=(",",":"),ensure_ascii=True)
    need(len(raw)<=16384)
    STAGE="summary"
    ROLE="none"
    DETAIL="none"
    summary(raw)
    print("HUB_HOSTED_LINUX_PREFLIGHT_SUMMARY_READY")

if __name__=="__main__":
    try:
        main()
    except (OSError,ValueError,UnicodeError) as exc:
        cls="guard"
        if isinstance(exc,OSError):
            cls={1:"permission",2:"absent",5:"io",13:"permission",20:"not-directory",22:"parameter",40:"symlink",75:"overflow"}.get(exc.errno,"other-oserror")
        elif isinstance(exc,UnicodeError):
            cls="encoding"
        print("HUB_HOSTED_LINUX_PREFLIGHT_REFUSED stage="+STAGE+" role="+ROLE+" detail="+DETAIL+" class="+cls)
        sys.exit(1)
