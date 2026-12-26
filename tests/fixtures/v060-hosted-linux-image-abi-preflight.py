#!/usr/bin/python3
"""Dormant bounded hosted Linux image metadata and Landlock ABI version query."""
import ctypes
import hashlib
import json
import os
import re
import selectors
import stat
import subprocess
import sys
import time

ACTIVE = True
PACKAGES = (
    "xvfb", "xauth", "xserver-common", "x11-xkb-utils", "xkb-data",
    "libgtk-3-0", "libgtk-3-0t64", "libglib2.0-0", "libglib2.0-0t64",
    "libdbus-1-3", "libx11-6", "libxext6", "libxres1",
    "bubblewrap", "util-linux", "systemd", "dbus", "libc6", "dpkg",
)
FILES = (
    ("xvfb", "/usr/bin/Xvfb"), ("xauth", "/usr/bin/xauth"),
    ("xkbcomp", "/usr/bin/xkbcomp"), ("xkb-rules", "/usr/share/X11/xkb/rules/evdev"),
    ("xkb-keycodes", "/usr/share/X11/xkb/keycodes/evdev"),
    ("gtk", "/usr/lib/x86_64-linux-gnu/libgtk-3.so.0"),
    ("gio", "/usr/lib/x86_64-linux-gnu/libgio-2.0.so.0"),
    ("gobject", "/usr/lib/x86_64-linux-gnu/libgobject-2.0.so.0"),
    ("glib", "/usr/lib/x86_64-linux-gnu/libglib-2.0.so.0"),
    ("dbus", "/usr/lib/x86_64-linux-gnu/libdbus-1.so.3"),
    ("x11", "/usr/lib/x86_64-linux-gnu/libX11.so.6"),
    ("xext", "/usr/lib/x86_64-linux-gnu/libXext.so.6"),
    ("xres", "/usr/lib/x86_64-linux-gnu/libXRes.so.1"),
    ("bwrap", "/usr/bin/bwrap"), ("unshare", "/usr/bin/unshare"),
    ("dpkg-query", "/usr/bin/dpkg-query"),
)
LIMIT = 32 * 1024 * 1024
TOTAL = 64 * 1024 * 1024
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

def meta(path, remaining):
    global DETAIL
    # Fixed absolute paths only. Every parent separately held and no links followed.
    parts = path.split("/")[1:]
    DETAIL="root-open"
    fds = [os.open("/", os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW)]
    def ancestry():
        global DETAIL
        for i,fd in enumerate(fds):
            literal="/"+"/".join(parts[:i])
            DETAIL="ancestor-fstat"
            held=os.fstat(fd)
            DETAIL="ancestor-kind"
            need(stat.S_ISDIR(held.st_mode))
            DETAIL="ancestor-protected"
            need(protected(held))
            DETAIL="ancestor-named-parity"
            need(stamp(held)==stamp(os.lstat(literal)))
    try:
        ancestry()
        for name in parts[:-1]:
            try:
                DETAIL="parent-open"
                fd = os.open(name, os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW, dir_fd=fds[-1])
            except FileNotFoundError:
                ancestry()
                DETAIL="parent-absence-readback"
                try:
                    os.stat(name,dir_fd=fds[-1],follow_symlinks=False)
                except FileNotFoundError:
                    return {"status":"parent-absent"},0
                need(False)
            fds.append(fd)
            DETAIL="parent-protected"
            need(protected(os.fstat(fd)))
        name = parts[-1]
        parent = fds[-1]
        DETAIL="leaf-lstat"
        try:
            s = os.stat(name,dir_fd=parent,follow_symlinks=False)
        except FileNotFoundError:
            ancestry()
            DETAIL="leaf-absence-readback"
            try:
                os.stat(name,dir_fd=parent,follow_symlinks=False)
            except FileNotFoundError:
                return {"status":"absent"},0
            need(False)
        DETAIL="leaf-owner"
        need(s.st_uid==0)
        DETAIL="leaf-named-parity"
        need(stamp(s)==stamp(os.lstat(path)))
        if stat.S_ISLNK(s.st_mode):
            # The link is classified only; neither its text nor its target is read.
            ancestry()
            DETAIL="link-held-parent-parity"
            need(stamp(os.stat(name,dir_fd=parent,follow_symlinks=False))==stamp(s))
            DETAIL="link-named-parity"
            need(stamp(os.lstat(path))==stamp(s))
            return {"status":"symlink-unresolved"},0
        DETAIL="leaf-regular"
        need(stat.S_ISREG(s.st_mode))
        DETAIL="leaf-protected"
        need(protected(s))
        DETAIL="leaf-nlink-one"
        need(s.st_nlink==1)
        DETAIL="leaf-size-cap"
        need(0<s.st_size<=min(LIMIT,remaining))
        DETAIL="leaf-open"
        fd = os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK,dir_fd=parent)
        try:
            DETAIL="leaf-held-pre"
            need(stamp(os.fstat(fd))==stamp(s))
            DETAIL="leaf-named-pre"
            need(stamp(os.lstat(path))==stamp(s))
            h = hashlib.sha256()
            count = 0
            while count < s.st_size:
                DETAIL="leaf-deadline"
                need(time.monotonic()<END)
                DETAIL="leaf-read"
                b = os.read(fd,min(65536,s.st_size-count))
                need(bool(b))
                h.update(b)
                count += len(b)
            DETAIL="leaf-eof"
            need(os.read(fd,1)==b"")
            DETAIL="leaf-held-post"
            need(stamp(os.fstat(fd))==stamp(s))
            DETAIL="leaf-parent-post"
            need(stamp(os.stat(name,dir_fd=parent,follow_symlinks=False))==stamp(s))
            ancestry()
            DETAIL="leaf-named-post"
            need(stamp(os.lstat(path))==stamp(s))
            return {"status":"regular-protected-local","bytes":count,"sha256":h.hexdigest(),"exec":bool(s.st_mode&0o111),"setid":bool(s.st_mode&0o6000)},count
        finally:
            os.close(fd)
    finally:
        for fd in reversed(fds):
            os.close(fd)

def package_rows():
    # Exact fixed tool invocation; no shell, no arbitrary argument or environment;
    # bounded output and deadline. Never signal a child or retry on refusal.
    argv=("/usr/bin/dpkg-query","-W","-f=${binary:Package}\\t${db:Status-Abbrev}\\t${Version}\\t${Architecture}\\n","--")+PACKAGES
    child=subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,close_fds=True,
        env={"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","HOME":"/nonexistent"})
    streams={child.stdout:bytearray(),child.stderr:bytearray()}
    with selectors.DefaultSelector() as sel:
        for f in streams:
            sel.register(f,selectors.EVENT_READ)
        while sel.get_map():
            left=END-time.monotonic()
            need(left>0)
            got=sel.select(min(left,1))
            for key,_ in got:
                f=key.fileobj
                remaining=16384-len(streams[f])
                b=os.read(f.fileno(),min(4096,remaining+1))
                if not b:
                    sel.unregister(f)
                else:
                    streams[f].extend(b)
                    need(len(streams[f])<=16384)
    remaining=END-time.monotonic()
    need(remaining>0)
    # Ordinary completion only; wait timeout raises with no kill or retry.
    code=child.wait(timeout=remaining)
    need(code in (0,1))
    out=bytes(streams[child.stdout]).decode("ascii")
    err=bytes(streams[child.stderr]).decode("ascii")
    child.stdout.close()
    child.stderr.close()
    seen={}
    for line in out.splitlines():
        a=line.split("\t")
        need(len(a)==4)
        name,status,version,arch=a
        name=name.removesuffix(":amd64")
        need(name in PACKAGES and name not in seen)
        need(status=="ii " and re.fullmatch(r"[A-Za-z0-9.+:~_-]{1,100}",version) and arch in ("amd64","all"))
        seen[name]={"status":"installed-local-db","version":version,"architecture":arch}
    missing=set(PACKAGES)-set(seen)
    expected={"dpkg-query: no packages found matching "+name for name in missing}
    need(len(err.splitlines())==len(expected) and set(err.splitlines())==expected)
    need(code==int(bool(missing)))
    return [{"package":n,**seen.get(n,{"status":"absent"})} for n in PACKAGES]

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
    STAGE="metadata"
    rows=[]
    total=0
    for role,path in FILES:
        ROLE=role
        DETAIL="none"
        obj,n=meta(path,TOTAL-total)
        rows.append({"role":role,**obj})
        total+=n
    dpkg=rows[-1]
    ROLE="dpkg-query"
    DETAIL="dpkg-precondition"
    need(dpkg["status"]=="regular-protected-local" and dpkg["exec"] and not dpkg["setid"])
    STAGE="packages"
    ROLE="none"
    DETAIL="none"
    packages=package_rows()
    STAGE="readback"
    ROLE="dpkg-query"
    DETAIL="none"
    obj,n=meta(FILES[-1][1],TOTAL-total)
    DETAIL="dpkg-readback-parity"
    need(obj=={k:v for k,v in dpkg.items() if k!="role"})
    total+=n
    receipt={"schema":1,"kind":"hosted-linux-image-abi-metadata-only","imageOS":im,"imageVersion":ver,
      "kernel":u.release,"architecture":u.machine,"abi":abi,"files":rows,"packages":packages,"bytesHashed":total,
      "fileCount":len(rows),"packageCount":len(packages),
      "localPackageDatabaseOnly":True,"signedPackageVerified":False,"runnerImageCryptographicProvenanceVerified":False,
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
    except (OSError,ValueError,UnicodeError,subprocess.SubprocessError) as exc:
        cls="guard"
        if isinstance(exc,OSError):
            cls={1:"permission",2:"absent",5:"io",13:"permission",20:"not-directory",22:"parameter",40:"symlink",75:"overflow"}.get(exc.errno,"other-oserror")
        elif isinstance(exc,UnicodeError):
            cls="encoding"
        elif isinstance(exc,subprocess.SubprocessError):
            cls="child"
        print("HUB_HOSTED_LINUX_PREFLIGHT_REFUSED stage="+STAGE+" role="+ROLE+" detail="+DETAIL+" class="+cls)
        sys.exit(1)
