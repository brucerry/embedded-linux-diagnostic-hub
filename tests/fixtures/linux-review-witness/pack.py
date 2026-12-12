"""Build a no-network initramfs from an admitted runtime and authentic installer output."""
import argparse
import base64
import gzip
import hashlib
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tempfile

from guest_accessibility_paths import EXEC_PATHS, DATA_PATHS
import admission
import bridge
import publish

FIXTURE=Path(__file__).resolve().parent
EXTRA=("admit_launch.py","verify_installed.py","wm_close.py","linux-private-display-control.py",
       "glx_probe.py","font_probe.py","private_bus.py","passive_atspi.py","admit_export.py","seed-machine-id.sh","probe_guest_a11y.py","stock-session.sh","registry_diagnostics.py","registry_ownership.py","read_registry_ownership.py","private_status_probe.py","proc_sample.py","tree_sample.py")
APPS=("sh","su","id","mount","stat","poweroff","sleep","hexdump","cat","rm","kill","uname")

def require(ok,label):
    if not ok: raise ValueError(label)

def pack(runtime,archive,receipt,descriptor,out,synthetic=False):
    os.umask(0o077)
    trusted=admission.admit(archive,receipt,descriptor,synthetic)
    uid,gid=trusted["uid"],trusted["gid"]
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
    data("verify",(FIXTURE/"guest-verify.sh").read_bytes(),0o755)
    for name in ("openbox-rc.xml","observer-preflight.py","modal-fixture.py","focus.py"):
        data("fixture/"+name,(FIXTURE/name).read_bytes())
    for name in EXTRA: data("fixture/"+name,(FIXTURE/name).read_bytes())
    data("fixture/a11y/session.conf",(FIXTURE/"guest-session.conf").read_bytes())
    data("fixture/a11y/org.a11y.Bus.service",(FIXTURE/"org.a11y.Bus.service").read_bytes())
    data("fixture/launch.py",(FIXTURE/"guest_launch.py").read_bytes())
    for module in ("prepare_control.py","rotate_lane_state.py","read_registry_empty.py","installed-projection.json"):
        data("fixture/"+module,(FIXTURE/module).read_bytes())
    encoded=(FIXTURE/"matched-minimal.asar.b64").read_bytes()
    require(0<len(encoded)<=16384,"control payload encoding size")
    minimal=base64.b64decode(b"".join(encoded.splitlines()),validate=True)
    require(hashlib.sha256(minimal).hexdigest()=="3316aac891a9f474c4a3a08d8cc197609441cec30f0cfcfa17a4e04b325a68c8","control payload digest")
    data("fixture/matched-minimal.asar",minimal)
    data("etc/fonts/fonts.conf",(FIXTURE/"fonts.conf").read_bytes())
    data("sealed-source/diagnostic-hub-setup-payload.json",publish.read_owned(descriptor,4*1024**2))
    checks=[]; size=0
    for guest,row in sorted(rows.items()):
        guest_a11y_system = guest in EXEC_PATHS or (guest in DATA_PATHS and guest.startswith("usr/"))
        require(guest_a11y_system or guest in {"bin/bash","bin/busybox","etc/os-release","usr/share/themes/Clearlooks/openbox-3/themerc"} or guest.startswith(("lib/","lib64/","usr/bin/","usr/lib/python3.13/","usr/share/X11/xkb/","usr/share/fonts/guest/")),"guest runtime path allowlist")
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
    need |= EXEC_PATHS | frozenset(x for x in DATA_PATHS if x.startswith("usr/"))
    need |= {"lib/x86_64-linux-gnu/libatspi.so.0"}
    require(need<=packed.keys(),"required runtime members")
    parent=out.parent.resolve(strict=True)
    require(out.is_absolute() and parent==out.parent and not os.path.lexists(out),"fresh owned output")
    with tempfile.TemporaryDirectory(prefix=".guest-image-",dir=parent) as tmp:
        emitted=Path(tmp)/"guest-initrd"
        with emitted.open("xb") as outfh:
            with gzip.GzipFile(fileobj=outfh,mode="wb",mtime=0,filename="",compresslevel=1) as gz:
                bridge.header(gz,1,".",stat.S_IFDIR|0o755,0,0,0)
                for idx,(n,(mode,content,u,g)) in enumerate(packed.items(),2):
                    if isinstance(content,dict):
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
