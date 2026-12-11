"""Build a no-network initramfs from an admitted runtime and authentic installer output."""
import argparse
import gzip
import hashlib
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tempfile

import admission
import bridge
import publish
from cooperative_install_state import JOURNAL_DIR, JOURNAL_PATH, unpack_sidecar
from guest_source_modes import bind_members,write_member
from cooperative_guest_files import load_files
from prepare_cooperative_profile import read_record

FIXTURE=Path(__file__).resolve().parent
EXTRA=("admit_launch.py","verify_installed.py","wm_close.py","linux-private-display-control.py",
       "glx_probe.py","font_probe.py")
APPS=("sh","su","id","mount","stat","poweroff","sleep","hexdump","cat","rm","kill","uname")

def require(ok,label):
    if not ok: raise ValueError(label)

def read_cooperative_manifest(directory):
    flags=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC
    fd=os.open(directory,flags)
    try:
        raw=read_record(fd,'cooperative-guest-files.sha256',8192)
    finally:
        os.close(fd)
    require(hashlib.sha256(raw).hexdigest()=='bb9c458d09a09f98e6c1f08feb4c2bee1cbf64e8ac81b20a44e3ed458aaad541',
            'cooperative fixture manifest changed')
    expected={}
    for line in raw.decode('ascii').splitlines():
        row=re.fullmatch(r'([0-9a-f]{64})  ([A-Za-z0-9_.-]+)',line)
        require(row is not None and row[2] not in expected,'cooperative fixture manifest syntax')
        expected[row[2]]=row[1]
    return expected

def pack(runtime,archive,receipt,descriptor,out,synthetic=False,*,source_inputs=None,cooperative=False):
    os.umask(0o077)
    trusted=admission.admit(archive,receipt,descriptor,synthetic)
    uid,gid=trusted["uid"],trusted["gid"]
    source_fd=None
    source_members=()
    if source_inputs is not None:
        require(not synthetic,"do not mix synthetic installer receipts with optional source")
        source_fd,plan,envelope_files=source_inputs
        require(stat.S_ISDIR(os.fstat(source_fd).st_mode),"guest source root is not a directory")
        source_members=bind_members(plan,envelope_files,uid,gid)
        if cooperative:
            source_members=tuple(
                ('home/tester/envelope/'+src,src,length,digest,mode,u,g)
                for _,src,length,digest,mode,u,g in source_members
            )
    cooperative_members=()
    if cooperative:
        require(not synthetic and source_inputs is not None, "cooperative guest needs authentic installed source")
        expected=read_cooperative_manifest(FIXTURE)
        cooperative_members=load_files(FIXTURE,expected)
    raw=publish.read_owned(runtime,1048576)
    table=bridge.document(raw)
    require(type(table) is dict and set(table)=={"schemaVersion","files"} and table["schemaVersion"]==1,"runtime manifest schema")
    rows=table["files"]; require(type(rows) is dict and 1<=len(rows)<=1600,"runtime manifest count")
    packed={}
    def add(n,mode,content=None,u=0,g=0):
        require(re.fullmatch(r"[a-zA-Z0-9._/+-]{1,320}",n) and not n.startswith("/")
                and all(x not in ("",".","..") for x in n.split("/")),"guest safe path")
        ns=n.rpartition("/")[0]
        if ns and ns not in packed: add(ns,stat.S_IFDIR|0o755)
        require(n not in packed,"duplicate guest path")
        packed[n]=(mode,content,u,g)
    def data(n,content,mode=0o644): add(n,stat.S_IFREG|mode,content)
    for n,mode in (("tmp",0o1777),("tmp/.X11-unix",0o1777),("proc",0o755),("sys",0o755),("dev",0o755),
                   ("home",0o755),("var/lib/xkb",0o1777)):
        add(n,stat.S_IFDIR|mode)
    for n in ("","/config","/data","/runtime","/tmp"):
        add("home/tester"+n,stat.S_IFDIR|0o700,u=uid,g=gid)
    for exe in APPS:
        add("bin/"+exe,stat.S_IFLNK|0o777,b"busybox")
    add("usr/lib/x86_64-linux-gnu/dri",stat.S_IFLNK|0o777,b"/lib/x86_64-linux-gnu/dri")
    data("etc/passwd",f"root:x:0:0:root:/root:/bin/sh\ntester:x:{uid}:{gid}:tester:/home/tester:/bin/sh\n".encode())
    data("etc/group",f"root:x:0:\ntester:x:{gid}:\n".encode())
    data("etc/shadow",b"root:!:1:0:99999:7:::\ntester:!:1:0:99999:7:::\n",0o600)
    data("etc/nsswitch.conf",b"passwd: files\ngroup: files\nshadow: files\nhosts: files\n")
    data("etc/hosts",b"127.0.0.1 localhost\n")
    data("fixture/ids",f"HUB_EXPECT_UID={uid}\nHUB_EXPECT_GID={gid}\nHUB_RECORDS_MODE={'synthetic' if synthetic else 'authentic'}\n".encode())
    data("init",(FIXTURE/"guest-init.sh").read_bytes(),0o755)
    verify=(FIXTURE/"guest-verify.sh").read_bytes()
    if cooperative:
        stock=b"/fixture/launch.py"
        if verify.count(stock)!=1 or not verify.endswith(stock+b"\n"):
            raise ValueError("stock launch control changed")
        verify=verify[:-len(stock)-1]+b"/fixture/boot_profile.py\n"
        data("fixture/boot-profile",b"cooperative-quit-v1\n",0o444)
        data("fixture/boot_profile.py",(FIXTURE/"boot_profile.py").read_bytes())
    data("verify",verify,0o755)
    for path,content in cooperative_members: data(path,content)
    for name in EXTRA: data("fixture/"+name,(FIXTURE/name).read_bytes())
    data("fixture/launch.py",(FIXTURE/"guest_launch.py").read_bytes())
    data("etc/fonts/fonts.conf",(FIXTURE/"fonts.conf").read_bytes())
    descriptor_bytes=publish.read_owned(descriptor,4*1024**2)
    if hashlib.sha256(descriptor_bytes).hexdigest()!=bridge.PIN:
        raise ValueError("guest descriptor changed before packaging")
    if cooperative:
        state=unpack_sidecar(publish.read_owned(receipt.parent/"cooperative-journal.json",16384),trusted)
        add("home/tester/"+JOURNAL_DIR,stat.S_IFDIR|0o700,u=uid,g=gid)
        add(JOURNAL_PATH,stat.S_IFREG|0o600,state,uid,gid)
        data("fixture/diagnostic-hub-witness-payload.json",descriptor_bytes,0o444)
        add("home/tester/envelope",stat.S_IFDIR|0o700,u=uid,g=gid)
        add("home/tester/envelope/diagnostic-hub-setup-payload.json",stat.S_IFREG|0o600,descriptor_bytes,uid,gid)
    else:
        data("sealed-source/diagnostic-hub-setup-payload.json",descriptor_bytes)
    for row in source_members:
        guest,src,length,digest,mode,u,g=row
        if cooperative:
            for parent in reversed(PurePosixPath(guest).parents):
                logical=parent.as_posix()
                if logical.startswith("home/tester/envelope/") and logical not in packed:
                    add(logical,stat.S_IFDIR|0o700,u=uid,g=gid)
        add(guest,mode,("verified-source-member",row),u,g)
    checks=[]; size=0
    for guest,row in sorted(rows.items()):
        require(guest in {"bin/bash","bin/busybox","etc/os-release"} or guest.startswith(("lib/","lib64/","usr/bin/","usr/lib/python3.13/","usr/share/X11/xkb/","usr/share/fonts/guest/")),"guest runtime path allowlist")
        require(type(row) is dict and set(row)=={"path","bytes","sha256","mode"} and row["mode"] in (0o755,0o644) and
                type(row["bytes"]) is int and 0<=row["bytes"]<=160*1024**2 and
                type(row["sha256"]) is str and re.fullmatch("[a-f0-9]{64}",row["sha256"]),"runtime manifest record")
        p=Path(row["path"])
        require(p.is_absolute() and p.resolve(strict=True)==p and p.is_relative_to(("/usr" if not p.is_relative_to("/workspace/shared") else "/workspace/shared")),"runtime file source")
        size+=row["bytes"];require(size<=410*1024**2,"runtime byte limit")
        checks.append(row["sha256"]+"  /"+guest)
        add(guest,stat.S_IFREG|row["mode"],row)
    data("runtime.sha256",("\n".join(checks)+"\n").encode())
    data("font.sha256",(rows["usr/share/fonts/guest/DejaVuSans.ttf"]["sha256"]+"  /usr/share/fonts/guest/DejaVuSans.ttf\n").encode())
    need={"bin/busybox","bin/bash","lib64/ld-linux-x86-64.so.2","usr/bin/Xvfb","usr/bin/python3.13","lib/x86_64-linux-gnu/libX11-xcb.so.1"}
    require(need<=packed.keys(),"required runtime members")
    parent=out.parent.resolve(strict=True)
    require(out.is_absolute() and parent==out.parent and not os.path.lexists(out),"fresh owned output")
    with tempfile.TemporaryDirectory(prefix=".guest-image-",dir=parent) as tmp:
        emitted=Path(tmp)/"guest-initrd"
        with emitted.open("xb") as outfh:
            with gzip.GzipFile(fileobj=outfh,mode="wb",mtime=0,filename="",compresslevel=1) as gz:
                bridge.header(gz,1,".",stat.S_IFDIR|0o755,0,0,0)
                for idx,(n,(mode,content,u,g)) in enumerate(packed.items(),2):
                    if isinstance(content,tuple) and len(content)==2 and content[0]=="verified-source-member":
                        write_member(gz,idx,content[1],source_fd,bridge.header)
                    elif isinstance(content,dict):
                        row=content;p=Path(row["path"]);before=p.lstat()
                        require(stat.S_ISREG(before.st_mode) and before.st_size==row["bytes"],"runtime file custody")
                        bridge.header(gz,idx,n,mode,u,g,row["bytes"])
                        h=hashlib.sha256()
                        with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
                            require(bridge.snapshot(os.fstat(f.fileno()))==bridge.snapshot(before),"runtime opened differently")
                            for block in iter(lambda:f.read(1024*1024),b""): h.update(block);gz.write(block)
                            require(bridge.snapshot(os.fstat(f.fileno()))==bridge.snapshot(before),"runtime changed while packaging")
                        require(h.hexdigest()==row["sha256"],"runtime content differs")
                        gz.write(b"\0"*((-row["bytes"])%4))
                    else:
                        raw=content or b""
                        bridge.header(gz,idx,n,mode,u,g,len(raw));gz.write(raw);gz.write(b"\0"*((-len(raw))%4))
                bridge.header(gz,len(packed)+2,"TRAILER!!!",0,0,0,0)
            with gzip.GzipFile(fileobj=outfh,mode="wb",mtime=0,filename="",compresslevel=1) as gz:
                h=hashlib.sha256()
                with os.fdopen(os.open(archive,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
                    require(f.name is not None and os.fstat(f.fileno()).st_size==trusted["cpioBytes"],"installer CPIO size changed")
                    for block in iter(lambda:f.read(1024*1024),b""): h.update(block);gz.write(block)
                require(h.hexdigest()==trusted["cpioSHA256"],"installer CPIO changed")
            outfh.flush();os.fsync(outfh.fileno())
        os.link(emitted,out)
    print("GUEST_BOOT_IMAGE_SEALED",len(packed),uid,gid,publish.sha(out),flush=True)

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    for arg in ("runtime","archive","receipt","descriptor","output"): ap.add_argument("--"+arg,type=Path,required=True)
    ap.add_argument("--synthetic-control",action="store_true")
    a=ap.parse_args(); pack(a.runtime,a.archive,a.receipt,a.descriptor,a.output,a.synthetic_control)
