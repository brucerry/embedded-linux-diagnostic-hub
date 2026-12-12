"""Produce a bounded, same-container Debian guest runtime file manifest."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess

LIBDIR=Path("/usr/lib/x86_64-linux-gnu")
GUEST_LIB=Path("lib/x86_64-linux-gnu")
SONAME=re.compile(r"[A-Za-z0-9_.+-]{1,120}")
EXECUTABLES=("bash","python3.13","unshare","xauth","xset","xkbcomp","openbox","xprop","xwininfo")
from guest_accessibility_paths import EXEC_PATHS, DATA_PATHS
OBSERVER_DATA=("usr/share/themes/Clearlooks/openbox-3/themerc",)
OPTIONAL_PROBE_FILES=("libX11-xcb.so.1","libGL.so.1","libGLX_mesa.so.0","dri/swrast_dri.so","libfontconfig.so.1")
MARKER="HUB_GUEST_RUNTIME_FILES_CHECKED"

def need(ok,m):
    if not ok: raise ValueError(m)

def digest(path):
    with path.open("rb") as h: return hashlib.file_digest(h,"sha256").hexdigest()

def make(xvfb,busybox,elf_closure):
    xvfb=xvfb.resolve(strict=True)
    busybox=busybox.resolve(strict=True)
    allowed_binary_prefixes=(Path("/usr/bin"),Path("/workspace/shared"))
    need(any(xvfb.is_relative_to(p) for p in allowed_binary_prefixes) and xvfb.name=="Xvfb","approved Xvfb executable path")
    need(any(busybox.is_relative_to(p) for p in allowed_binary_prefixes) and busybox.name=="busybox","approved BusyBox executable path")
    rows={}
    def add(guest,src):
        guest=str(guest)
        p=Path(guest)
        need(not p.is_absolute() and all(x not in ("",".","..") for x in guest.split("/")),"guest file path")
        src=Path(src).resolve(strict=True)
        st=src.stat()
        need(stat.S_ISREG(st.st_mode) and 0<=st.st_size<=160*1024*1024,"source file scope")
        row=dict(path=str(src),bytes=st.st_size,sha256=digest(src),mode=0o755 if st.st_mode&0o111 else 0o644)
        old=rows.get(guest)
        need(old is None or (old["sha256"],old["bytes"],old["mode"])==(row["sha256"],row["bytes"],row["mode"]),"overlapping runtime providers")
        rows.setdefault(guest,row)
    link_env=dict(PATH="/usr/bin:/bin",LANG="C",LC_ALL="C")
    def elf(guest,src,extra_lib=None):
        add(guest,src)
        env={**link_env}
        if extra_lib: env["LD_LIBRARY_PATH"]=str(extra_lib)
        content=subprocess.check_output(["/usr/bin/ldd",str(src)],env=env,text=True,timeout=10)
        need("not found" not in content,"unresolved ELF runtime")
        for row in content.splitlines():
            m=re.fullmatch(r"\s*(?:(\S+) => )?(/\S+) \(0x[0-9a-f]+\)\s*",row)
            if not m: continue
            name,target=m.groups()
            if name:
                resolved=Path(target).resolve(strict=True)
                approved=resolved.is_relative_to(LIBDIR) or bool(extra_lib and resolved.is_relative_to(extra_lib.resolve(strict=True)))
                need(SONAME.fullmatch(name) and approved,"library resolution outside Debian runtime")
                add(GUEST_LIB/name,target)
            else:
                need(Path(target).name=="ld-linux-x86-64.so.2","dynamic loader identity")
                add("lib64/ld-linux-x86-64.so.2",target)
    add("bin/busybox",busybox)
    elf("usr/bin/Xvfb",xvfb,xvfb.parent.parent/"lib/x86_64-linux-gnu" if xvfb.is_relative_to("/workspace/shared") else None)
    for name in EXECUTABLES:
        elf("usr/bin/"+name,Path("/usr/bin")/name)
    for name in sorted(EXEC_PATHS):
        elf(name,Path("/"+name))
    for name in sorted(x for x in DATA_PATHS if x.startswith("usr/")):
        p=Path("/"+name)
        need(not p.is_symlink() and p.resolve(strict=True)==p and 0<p.stat().st_size<=(1024*1024 if p.name=="gschemas.compiled" else 16384),
             "accessibility configuration origin or length")
        add(name,p)
    elf(GUEST_LIB/"libatspi.so.0",LIBDIR/"libatspi.so.0")
    for name in OBSERVER_DATA:
        p=Path("/"+name)
        need(not p.is_symlink() and p.resolve(strict=True)==p and p.stat().st_size<=16384,"observer theme scope")
        add(name,p)
    add("bin/bash","/usr/bin/bash")
    for name in OPTIONAL_PROBE_FILES:
        elf(GUEST_LIB/name,LIBDIR/name)
    for name in ("libEGL.so.1","libGLX.so.0","libGLdispatch.so.0"):
        if (LIBDIR/name).exists(): elf(GUEST_LIB/name,LIBDIR/name)
    for base in (Path("/usr/lib/python3.13"),Path("/usr/share/X11/xkb")):
        for p in sorted(base.rglob("*")):
            if p.is_file() and not p.is_symlink() and "__pycache__" not in p.parts and "test" not in p.parts:
                need(p.resolve().is_relative_to(base),"runtime file traversal")
                guest=p.as_posix().lstrip("/")
                if p.suffix==".so": elf(guest,p)
                else: add(guest,p)
    add("usr/share/fonts/guest/DejaVuSans.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
    add("etc/os-release","/etc/os-release")
    if elf_closure:
        raw=elf_closure.read_bytes()
        need(len(raw)<=65536,"static ELF closure bound")
        loaded=json.loads(raw)["providers"]
        need(1<=len(loaded)<=180 and "ld-linux-x86-64.so.2" in loaded,"static ELF closure scope")
        for name,row in sorted(loaded.items()):
            need(SONAME.fullmatch(name) and row["guest"]==str(GUEST_LIB/name),"static ELF closure entry")
            p=Path(row["provider"])
            need(p.resolve(strict=True).is_relative_to(LIBDIR) and digest(p)==row["sha256"],"static provider identity")
            add(row["guest"],p)
    need(1<=len(rows)<=1600 and sum(v["bytes"] for v in rows.values())<=410*1024*1024,"runtime inventory cap")
    return dict(schemaVersion=1,files=rows)

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    for k in ("xvfb","busybox","output"): ap.add_argument("--"+k,type=Path,required=True)
    ap.add_argument("--elf-closure",type=Path)
    args=ap.parse_args()
    os.umask(0o077)
    r=make(args.xvfb,args.busybox,args.elf_closure)
    with args.output.open("x",encoding="ascii") as f: json.dump(r,f,sort_keys=True,separators=(',',':'));f.write("\n")
    print(MARKER,len(r["files"]),sum(v["bytes"] for v in r["files"].values()),digest(args.output))
