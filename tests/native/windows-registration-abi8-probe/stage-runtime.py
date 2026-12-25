#!/usr/bin/env python3
"""Stage only the exact independently selected vendor ZIP into disposable root.
No vendor/addon execution, no general ZIP extraction, no network.
"""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import zipfile

SIZE=157998329
SHA="9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db"
CHUNK=1048576
# The selected exact source SHA and expected manifest summary are pinned by
# the final direct-frozen overlay before any stage call. No default/fallback.
DATA_SHA="f5e9f1d15f163b00baa80eccab82a424806919e80665212f05a604d8853b7245"
SELECTION_SHA="dd8995d983a03e26c5ea33178fdcfc947ec58ba810efdd80bec6254fdba1c774"

class Refused(Exception): pass
def need(ok,phase):
    if not ok: raise Refused(phase)
def sha(data): return hashlib.sha256(data).hexdigest()
# Use identical native query ABI on actual CRT fd and independently named
# nofollow metadata handle. CPython path stat and fstat have different
# Windows compatibility ctime/mode projections; these are not physical IDs.
import ctypes
from ctypes import wintypes
import msvcrt
from collections import namedtuple
class Basic(ctypes.Structure):
    _fields_=[("creation",ctypes.c_longlong),("access",ctypes.c_longlong),
              ("write",ctypes.c_longlong),("change",ctypes.c_longlong),
              ("attrs",wintypes.DWORD)]
class Standard(ctypes.Structure):
    _fields_=[("allocation",ctypes.c_longlong),("end",ctypes.c_longlong),
              ("links",wintypes.DWORD),("delete",ctypes.c_ubyte),("directory",ctypes.c_ubyte)]
class FileId(ctypes.Structure):
    _fields_=[("volume",ctypes.c_ulonglong),("value",ctypes.c_ubyte*16)]
class Tag(ctypes.Structure):
    _fields_=[("attrs",wintypes.DWORD),("tag",wintypes.DWORD)]
Snap=namedtuple("Snap","identity creation write change attrs size links directory")
K=ctypes.WinDLL("kernel32.dll",use_last_error=True)
K.GetFileInformationByHandleEx.argtypes=[wintypes.HANDLE,ctypes.c_int,ctypes.c_void_p,wintypes.DWORD]
K.GetFileInformationByHandleEx.restype=wintypes.BOOL
K.GetFinalPathNameByHandleW.argtypes=[wintypes.HANDLE,wintypes.LPWSTR,wintypes.DWORD,wintypes.DWORD]
K.GetFinalPathNameByHandleW.restype=wintypes.DWORD
K.CreateFileW.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,wintypes.DWORD,ctypes.c_void_p,
                        wintypes.DWORD,wintypes.DWORD,wintypes.HANDLE]
K.CreateFileW.restype=wintypes.HANDLE
K.CloseHandle.argtypes=[wintypes.HANDLE]
K.CloseHandle.restype=wintypes.BOOL
INVALID=ctypes.c_void_p(-1).value
def snapshot(h,p,directory=False):
    need(h not in (None,0,INVALID),"custody-handle")
    basic,standard,identity,tag=Basic(),Standard(),FileId(),Tag()
    need(tuple(map(ctypes.sizeof,(basic,standard,identity,tag)))==(40,24,24,8),"custody-abi")
    for kind,record in ((0,basic),(1,standard),(18,identity),(9,tag)):
        need(K.GetFileInformationByHandleEx(h,kind,ctypes.byref(record),ctypes.sizeof(record)),
             "custody-query")
    attrs=tag.attrs
    need(attrs==basic.attrs and not attrs&0x400 and tag.tag==0
         and bool(attrs&0x10)==directory and bool(standard.directory)==directory
         and standard.delete==0 and standard.end>=0 and (directory or standard.links==1),
         "custody-kind")
    value=bytes(identity.value)
    need(identity.volume!=0 and any(value),"custody-id")
    actual=ctypes.create_unicode_buffer(32768)
    n=K.GetFinalPathNameByHandleW(h,actual,len(actual),0)
    expected=os.path.abspath(p)
    need(0<n<len(actual) and actual.value.startswith("\\\\?\\")
         and os.path.normcase(actual.value[4:])==os.path.normcase(expected)
         and re.fullmatch(r"[A-Za-z]:\\.*",expected) is not None,
         "custody-name")
    return Snap((identity.volume,value),basic.creation,basic.write,basic.change,
                attrs,standard.end,standard.links,directory)
def fd_snapshot(f,p):
    return snapshot(msvcrt.get_osfhandle(f.fileno()),p)
def key(s): return s
def plain(p,dir=False):
    # Named read-only query. Share read/write only for coexistence with the
    # single already-owned private output writer; never share delete.
    # The separate PowerShell archive hold remains FileShare.Read.
    name=os.path.abspath(p)
    flags=0x00200000|(0x02000000 if dir else 0)
    h=K.CreateFileW(name,0x00100080,3,None,3,flags,None)
    need(h not in (None,0,INVALID),"custody-open")
    try:
        return snapshot(h,name,dir)
    finally:
        need(K.CloseHandle(h),"custody-close")
def read(p,n,expected):
    s=plain(p)
    need(s.size==n and s.links==1,"read")
    out=bytearray()
    with open(p,"rb",buffering=0) as f:
        need(key(fd_snapshot(f,p))==key(s),"read")
        while len(out)<n:
            b=f.read(min(CHUNK,n-len(out)))
            need(bool(b),"read")
            out.extend(b)
        need(f.read(1)==b"" and key(fd_snapshot(f,p))==key(s)
             and key(plain(p))==key(s) and sha(out)==expected,"read")
    return out
def small(p,expected):
    s=plain(p)
    need(0<s.size<=512*1024,"read")
    return read(p,s.size,expected)
def no_dups(rows):
    result={}
    for k,v in rows:
        need(k not in result,"selection")
        result[k]=v
    return result
def selected(p):
    raw=small(p,SELECTION_SHA)
    o=json.loads(raw.decode("ascii"),object_pairs_hook=no_dups)
    need((json.dumps(o,ensure_ascii=True,sort_keys=True,separators=(",",":"))+"\n").encode("ascii")==raw,
         "selection")
    return o
def ensure_root(root):
    need(sys.platform=="win32" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted"
         and os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub"
         and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450"
         and os.environ.get("GITHUB_REF")=="refs/heads/ci/v060-windows-electron-abi8-runtime-stdout-shape-20261225"
         and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","context")
    run=os.environ.get("GITHUB_RUN_ID","")
    temp=os.environ.get("RUNNER_TEMP","")
    need(re.fullmatch(r"[1-9][0-9]{0,20}",run) is not None and os.path.isabs(temp),"context")
    expected=os.path.join(temp,"HubElectronRuntime-"+run)
    need(os.path.isabs(root) and os.path.normcase(os.path.abspath(root))==os.path.normcase(os.path.abspath(expected)),"context")
    plain(root,True)
def stage(root,source):
    ensure_root(root)
    original_root=plain(root,True).identity
    # Source is exact reviewed overlay, caller independently pins and holds
    # these exact named files. No caller-supplied vendor extractor or modules.
    expected=selected(source/"vendor-selection.json")
    code=small(source/"vendor-data.py",DATA_SHA)
    scope={"__name__":"hub_vendor_data_only","__file__":str(source/"vendor-data.py")}
    exec(compile(bytes(code),"vendor-data.py","exec",dont_inherit=True,optimize=0),scope)
    archive=Path(root)/"electron-v44.5.1-win32-x64.zip"
    archive_before=plain(archive)
    raw=read(archive,SIZE,SHA)
    manifest,encoded,result=scope["receipt"](raw)
    need(result==expected,"selection")
    need(sha(encoded)==result["manifestSHA256"],"selection")
    rt=Path(root)/"runtime"
    os.mkdir(rt)
    original_runtime=plain(rt,True).identity
    dirs=manifest["directories"]
    rows=manifest["files"]
    for name in sorted(dirs,key=lambda x:(x.count("/"),x)):
        p=rt.joinpath(*name.split("/"))
        plain(p.parent,True)
        os.mkdir(p)
        plain(p,True)
    with zipfile.ZipFile(io.BytesIO(raw),"r") as z:
        # The prior exact physical parser validated every local/central record,
        # canonical names/aliases, extents, decompression/CRC, all file digests
        # and vendor EAT before any output. Never use extract()/extractall().
        for row in rows:
            rel=row["rel"]
            p=rt.joinpath(*rel.split("/"))
            plain(p.parent,True)
            zi=z.getinfo(rel)
            need(zi.filename==rel and not zi.is_dir() and zi.file_size==row["size"],"member")
            actual=0;h=hashlib.sha256()
            with z.open(zi,"r") as inp,open(p,"x+b",buffering=0) as out:
                initial=fd_snapshot(out,p)
                need(initial.size==0 and initial.links==1 and not initial.directory,"member-create")
                while actual<row["size"]:
                    part=inp.read(min(CHUNK,row["size"]-actual))
                    need(bool(part),"member-write")
                    need(out.write(part)==len(part),"member-write")
                    actual+=len(part);h.update(part)
                need(inp.read(1)==b"" and actual==row["size"] and h.hexdigest()==row["sha256"],"member-write")
                out.flush();os.fsync(out.fileno())
                current=fd_snapshot(out,p)
                named=plain(p)
                # Windows timestamps can finalize at writer close; during
                # the actual write compare identity/type/extent only, then
                # full metadata and content after acknowledged close.
                need(current.size==actual and current.identity==initial.identity
                     and (named.identity,named.size,named.links,named.attrs,named.directory)==
                         (current.identity,current.size,current.links,current.attrs,current.directory),"member-write")
            # Named readback, not only the bytes supplied to write().
            check=plain(p)
            need(check.identity==current.identity and check.size==actual,"member-identity")
            h=hashlib.sha256();n=0
            with open(p,"rb",buffering=0) as f:
                need(key(fd_snapshot(f,p))==key(check),"member-readback")
                while n<row["size"]:
                    part=f.read(min(CHUNK,row["size"]-n))
                    need(bool(part),"member-readback")
                    h.update(part);n+=len(part)
                need(f.read(1)==b"" and key(fd_snapshot(f,p))==key(check)
                     and key(plain(p))==key(check),"member-readback")
            need(n==row["size"] and check.links==1 and h.hexdigest()==row["sha256"],"member-readback")
    observed_dirs=[];observed_files=[]
    for base,ds,fs in os.walk(rt,topdown=True,followlinks=False):
        plain(base,True)
        for name in ds:
            p=Path(base)/name;plain(p,True)
            observed_dirs.append(p.relative_to(rt).as_posix())
        for name in fs:
            p=Path(base)/name;plain(p)
            observed_files.append(p.relative_to(rt).as_posix())
        need(len(observed_dirs)<=len(dirs) and len(observed_files)<=len(rows),"inventory")
    need(sorted(observed_dirs)==dirs and sorted(observed_files)==[r["rel"] for r in rows],"inventory")
    need(key(plain(archive))==key(archive_before)
         and plain(root,True).identity==original_root and plain(rt,True).identity==original_runtime,"archive-readback")
    out=Path(root)/"vendor-manifest.json"
    with open(out,"xb",buffering=0) as f:
        need(f.write(encoded)==len(encoded),"manifest")
        f.flush();os.fsync(f.fileno())
    need(read(out,len(encoded),result["manifestSHA256"])==encoded,"manifest")
    print("HUB_ELECTRON_VENDOR_STAGE_OK manifest="+result["manifestSHA256"]+" files="+str(result["files"]),flush=True)

if __name__=="__main__":
    try:
        need(len(sys.argv)==2,"args")
        need(re.fullmatch(r"[0-9a-f]{64}",DATA_SHA) and re.fullmatch(r"[0-9a-f]{64}",SELECTION_SHA),"selection")
        source=Path(__file__).resolve().parent
        need(source.name=="windows-registration-abi8-probe","source")
        stage(sys.argv[1],source)
    except Refused as exc:
        print("HUB_ELECTRON_VENDOR_STAGE_REFUSED phase="+str(exc),flush=True)
        sys.exit(1)
    except Exception:
        print("HUB_ELECTRON_VENDOR_STAGE_REFUSED phase=io-or-format",flush=True)
        sys.exit(1)
