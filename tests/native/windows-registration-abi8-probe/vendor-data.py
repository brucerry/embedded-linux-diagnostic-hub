#!/usr/bin/env python3
"""Read-only exact public vendor ZIP/PE evidence. No extraction or load."""
import hashlib
import json
import os
import re
import stat
import struct
import sys
import zlib

ZIP_SIZE = 157998329
ZIP_SHA = "9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db"
SOURCE = "19c601167d4ae75989938416c18ed81eb21c6020"
TARGET = ("napi_get_version", "napi_check_object_type_tag")
MAX_MEMBER = 512 * 1024 * 1024
MAX_TOTAL = 1024 * 1024 * 1024
MAX_ENTRIES = 1024
CHUNK = 1048576

class Refused(Exception): pass

def need(ok, phase):
    if not ok:
        raise Refused(phase)

def unpack(fmt, raw, at, phase):
    n = struct.calcsize(fmt)
    need(0 <= at <= len(raw) and n <= len(raw)-at, phase)
    return struct.unpack_from(fmt, raw, at)

def namesafe(raw, directory):
    need(0 < len(raw) <= 240 and raw.isascii(), "zip-name")
    text = raw.decode("ascii")
    need(text.endswith("/") == directory, "zip-name")
    parts = (text[:-1] if directory else text).split("/")
    need(len(parts) <= 12, "zip-name")
    for p in parts:
        need(re.fullmatch(r"[A-Za-z0-9_.+ -]{1,128}", p) is not None
             and p not in (".", "..") and p[0]!=" " and p[-1] not in ". "
             and p.split(".")[0].upper() not in
                 {"CON","PRN","AUX","NUL","COM1","COM2","COM3","COM4","COM5",
                  "COM6","COM7","COM8","COM9","LPT1","LPT2","LPT3","LPT4",
                  "LPT5","LPT6","LPT7","LPT8","LPT9"}, "zip-name")
    return "/".join(parts)

def extras(raw):
    # Never interpret path/size/NTFS alternate-name or ZIP64 decorations.
    # Timestamp and Unix uid/gid are metadata only, ignored for extraction;
    # their framing must be exact and unique.
    at = 0
    seen = set()
    while at < len(raw):
        kind, n = unpack("<HH",raw,at,"zip-extra")
        at += 4
        need(kind in (0x5455,0x7875) and kind not in seen and n <= len(raw)-at,
             "zip-extra")
        seen.add(kind)
        if kind == 0x5455:
            need(1 <= n <= 13 and not raw[at]&~7 and (n-1)%4==0,"zip-extra")
        else:
            need(5 <= n <= 35 and raw[at] == 1,"zip-extra")
            a = raw[at+1]
            need(1 <= a <= 16 and 2+a < n,"zip-extra")
            b = raw[at+2+a]
            need(1 <= b <= 16 and 3+a+b == n,"zip-extra")
        at += n

def parse_zip(raw):
    # Exactly one ordinary single-disk EOCD, no preamble/trailer/comments,
    # no multi-disk/ZIP64 and no concealed local entries or gaps.
    end = len(raw)-22
    sig,disk,cd_disk,nd,n,cd_size,cd_at,comment=unpack("<4s4H2IH",raw,end,"zip-end")
    need(sig==b"PK\x05\x06" and disk==cd_disk==0 and nd==n and 0<n<=MAX_ENTRIES
         and comment==0 and cd_at>0 and cd_at+cd_size==end,"zip-end")
    at=cd_at
    rows=[]
    seen={}
    directories={}
    total=0
    for _ in range(n):
        sig,made,version,flags,method,tm,day,crc,compressed,size,nlen,xlen,clen,disk,internal,external,local=unpack("<4s6H3I5H2I",raw,at,"zip-central")
        need(sig==b"PK\x01\x02" and made>>8 in (0,3,10,19)
             and 10<=version<=63 and disk==0 and clen==0
             and method in (0,8) and flags&~0x80e==0
             and (method==8 or flags&6==0)
             and compressed<=ZIP_SIZE and size<=MAX_MEMBER and local<cd_at,
             "zip-central")
        stop=at+46+nlen+xlen+clen
        need(0<nlen<=240 and stop<=end,"zip-central")
        namebytes=raw[at+46:at+46+nlen]
        extras(raw[at+46+nlen:stop])
        directory=namebytes.endswith(b"/")
        name=namesafe(namebytes,directory)
        mode=external>>16
        dtype=stat.S_IFMT(mode)
        need(not external&0x400 and dtype in (0,stat.S_IFDIR if directory else stat.S_IFREG)
             and (not external&0x10 or directory)
             and (not directory or size==0 and crc==0),
             "zip-type")
        key=name.lower()
        need(key not in seen,"zip-alias")
        seen[key]=(name,directory)
        for j in range(1,len(name.split("/"))):
            parent="/".join(name.split("/")[:j])
            old=directories.setdefault(parent.lower(),parent)
            need(old==parent,"zip-alias")
        if directory:
            old=directories.setdefault(key,name)
            need(old==name,"zip-alias")
        total+=size
        need(total<=MAX_TOTAL,"zip-size")
        rows.append((name,directory,namebytes,version,flags,method,tm,day,crc,compressed,size,local))
        at=stop
    need(at==end,"zip-central")
    for key,d in directories.items():
        if key in seen:
            need(seen[key]==(d,True),"zip-alias")
    need(seen.get("electron.exe")==("electron.exe",False),"zip-main")
    cursor=0
    output=[]
    main=None
    for name,directory,namebytes,version,flags,method,tm,day,crc,compressed,size,local in sorted(rows,key=lambda r:r[-1]):
        need(local==cursor,"zip-local")
        sig,lv,lf,lm,lt,ld,lc,lcs,ls,nlen,xlen=unpack("<4s5H3I2H",raw,local,"zip-local")
        data=local+30+nlen+xlen
        need(sig==b"PK\x03\x04" and (lv,lf,lm,lt,ld)==(version,flags,method,tm,day)
             and nlen==len(namebytes) and data<=cd_at and compressed<=cd_at-data
             and raw[local+30:local+30+nlen]==namebytes,
             "zip-local")
        extras(raw[local+30+nlen:data])
        stop=data+compressed
        if flags&8:
            need((lc,lcs,ls) in ((0,0,0),(crc,compressed,size)),"zip-descriptor")
            if raw[stop:stop+4]==b"PK\x07\x08":
                stop+=4
            need(stop+12<=cd_at and unpack("<3I",raw,stop,"zip-descriptor")==(crc,compressed,size),
                 "zip-descriptor")
            stop+=12
        else:
            need((lc,lcs,ls)==(crc,compressed,size),"zip-local")
        cursor=stop
        h=hashlib.sha256()
        v=0
        actual=0
        capture=bytearray() if name=="electron.exe" else None
        z=zlib.decompressobj(-15) if method==8 else None
        need(method!=0 or compressed==size,"zip-size")
        def consume(piece):
            nonlocal actual,v
            actual+=len(piece)
            need(actual<=size,"zip-inflate")
            h.update(piece)
            v=zlib.crc32(piece,v)
            if capture is not None:
                capture.extend(piece)
        for a in range(data,data+compressed,CHUNK):
            chunk=raw[a:min(a+CHUNK,data+compressed)]
            if z is None:
                consume(chunk)
            else:
                need(not z.eof,"zip-inflate")
                while chunk:
                    piece=z.decompress(chunk,min(CHUNK,size-actual+1))
                    consume(piece)
                    need(not z.unused_data,"zip-inflate")
                    tail=z.unconsumed_tail
                    need(not tail or len(tail)<len(chunk) or len(piece)>0,"zip-inflate")
                    chunk=tail
        need(z is None or z.eof and not z.unused_data and not z.unconsumed_tail,"zip-inflate")
        need(actual==size and v==crc,"zip-member")
        if directory:
            need(actual==0,"zip-type")
        else:
            output.append({"rel":name,"size":size,"sha256":h.hexdigest()})
        if capture is not None:
            main=capture
    need(cursor==cd_at and main is not None and len(main)>0,"zip-local")
    return sorted(output,key=lambda r:r["rel"]), sorted(directories.values()), main

def pe_exports(raw):
    # Data-only PE32+ executable, not DLL. File RVAs map only into actual
    # initialized raw section bytes. No interpretation of a certificate as
    # loaded image (archive attestation binds whole file).
    need(len(raw)>=64 and raw[:2]==b"MZ","pe-dos")
    pe,=unpack("<I",raw,60,"pe-dos")
    need(64<=pe<=1048576 and raw[pe:pe+4]==b"PE\0\0","pe-headers")
    machine,n,stamp,symbols,nsym,opt,chars=unpack("<HHIIIHH",raw,pe+4,"pe-headers")
    oa=pe+24
    need(machine==0x8664 and 1<=n<=96 and opt==240 and chars&2 and not chars&0x2000
         and oa+opt+40*n<=len(raw),"pe-headers")
    need(unpack("<H",raw,oa,"pe-headers")== (0x20b,),"pe-headers")
    image,headers=unpack("<II",raw,oa+56,"pe-headers")
    nd,=unpack("<I",raw,oa+108,"pe-headers")
    need(nd==16 and oa+opt+40*n<=headers<=len(raw) and headers<=image<=MAX_MEMBER,
         "pe-headers")
    rva,size=unpack("<II",raw,oa+112,"pe-export")
    need(40<=size<=64*1024*1024 and rva>0 and rva+size<=image,"pe-export")
    areas=[]
    fileareas=[(0,headers)]
    for i in range(n):
        at=oa+opt+40*i
        vs,va,rs,ra,rel,line,nrel,nline,flags=unpack("<6I2HI",raw,at+8,"pe-sections")
        span=max(vs,rs)
        need(span>0 and headers<=va and va+span<=image
             and (rs==0 or headers<=ra and ra+rs<=len(raw)),"pe-sections")
        areas.append((va,va+span,ra,rs,flags))
        if rs:
            fileareas.append((ra,ra+rs))
    for ranges in (sorted((a,b) for a,b,*_ in areas), sorted(fileareas)):
        need(all(ranges[i-1][1]<=ranges[i][0] for i in range(1,len(ranges))),"pe-sections")
    def locate(addr,count):
        need(count>0 and addr>0 and addr+count<=image,"pe-rva")
        hits=[(p+addr-a,f) for a,b,p,rs,f in areas if a<=addr and addr+count<=a+rs and addr+count<=b]
        need(len(hits)==1,"pe-rva")
        return hits[0]
    def get(addr,fmt):
        p,_=locate(addr,struct.calcsize(fmt))
        return unpack(fmt,raw,p,"pe-rva")
    def string(addr):
        p,_=locate(addr,1)
        area=next(a for a in areas if a[0]<=addr<a[0]+a[3])
        bound=min(p+4097,area[2]+area[3])
        end=raw.find(b"\0",p,bound)
        need(end>p and all(0x20<=v<=0x7e for v in raw[p:end]),"pe-export-name")
        return bytes(raw[p:end]).decode("ascii")
    locate(rva,size)
    a,b,major,minor,image_name,base,nfunc,nnames,functions,names,nord= get(rva,"<IIHH7I")
    need(1<=nfunc<=200000 and 1<=nnames<=nfunc and base+nfunc<=0x100000000,
         "pe-export")
    string(image_name)  # do not infer actual loaded basename from PE library name
    locate(functions,nfunc*4);locate(names,nnames*4);locate(nord,nnames*2)
    selected={}
    all_names=set()
    total_names=0
    prev=None
    for i in range(nnames):
        name=string(get(names+4*i,"<I")[0])
        total_names+=len(name)
        need(total_names<=32*1024*1024,"pe-export-name")
        idx=get(nord+2*i,"<H")[0]
        need(name not in all_names and (prev is None or prev<name) and idx<nfunc,"pe-export-name")
        prev=name
        all_names.add(name)
        if name in TARGET:
            addr=get(functions+4*idx,"<I")[0]
            need(not rva<=addr<rva+size,"pe-forwarder")
            _,flags=locate(addr,1)
            need(flags&0x20000000 and not flags&0x80000000,"pe-code")
            selected[name]={"rva":addr,"ordinal":base+idx}
    need(set(selected)==set(TARGET)
         and len({v["rva"] for v in selected.values()})==2
         and len({v["ordinal"] for v in selected.values()})==2,"pe-target")
    hits={v["rva"]:0 for v in selected.values()}
    for i in range(nfunc):
        addr=get(functions+4*i,"<I")[0]
        if addr in hits:
            hits[addr]+=1
    need(all(v==1 for v in hits.values()),"pe-target-alias")
    selected_indices={v["ordinal"]-base for v in selected.values()}
    counts={i:0 for i in selected_indices}
    for i in range(nnames):
        idx=get(nord+2*i,"<H")[0]
        if idx in counts: counts[idx]+=1
    need(all(v==1 for v in counts.values()),"pe-target-alias")
    return {"imageSize":image,"selected":selected}

def receipt(data):
    need(len(data)==ZIP_SIZE and hashlib.sha256(data).hexdigest()==ZIP_SHA,"archive-identity")
    files,dirs,main=parse_zip(data)
    pe=pe_exports(main)
    manifest={"schemaVersion":1,"archiveSHA256":ZIP_SHA,"sourceCommit":SOURCE,
              "directories":dirs,"files":files,"electronPE":pe}
    encoded=(json.dumps(manifest,sort_keys=True,ensure_ascii=True,separators=(",",":"))+"\n").encode("ascii")
    need(len(encoded)<=512*1024,"manifest")
    row=next(r for r in files if r["rel"]=="electron.exe")
    return manifest,encoded,{"schemaVersion":1,"archiveSHA256":ZIP_SHA,"sourceCommit":SOURCE,
          "directories":len(dirs),"files":len(files),"bytes":sum(r["size"] for r in files),
          "manifestSHA256":hashlib.sha256(encoded).hexdigest(),
          "electronSHA256":row["sha256"],"electronBytes":row["size"],"electronPE":pe,
          "runtimeExecuted":False}

def held_read(path):
    # Cloud Linux read-only exact known parent; no path exploration.
    need(sys.platform=="linux" and os.getuid()==os.geteuid()!=0
         and os.path.isabs(path) and os.path.realpath(path)==path,"custody-root")
    parent,name=os.path.split(path)
    need(name=="electron-v44.5.1-win32-x64.zip","custody-name")
    d=os.open(parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    f=None
    try:
        ds=os.fstat(d)
        need(stat.S_ISDIR(ds.st_mode) and ds.st_uid==os.getuid()
             and stat.S_IMODE(ds.st_mode)==0o700,"custody-root")
        f=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK,dir_fd=d)
        s=os.fstat(f)
        def key(v):
            return (v.st_dev,v.st_ino,v.st_mode,v.st_nlink,v.st_uid,v.st_size,v.st_mtime_ns,v.st_ctime_ns)
        need(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and s.st_nlink==1
             and stat.S_IMODE(s.st_mode)==0o400 and s.st_size==ZIP_SIZE
             and key(os.stat(name,dir_fd=d,follow_symlinks=False))==key(s),"custody-file")
        raw=bytearray()
        while len(raw)<ZIP_SIZE:
            p=os.read(f,min(CHUNK,ZIP_SIZE-len(raw)))
            need(bool(p),"archive-read")
            raw.extend(p)
        need(os.read(f,1)==b"","archive-read")
        result=receipt(raw)[2]
        need(key(os.fstat(f))==key(s) and key(os.stat(name,dir_fd=d,follow_symlinks=False))==key(s)
             and key(os.fstat(d))==key(ds) and key(os.stat(parent,follow_symlinks=False))==key(ds),
             "custody-recheck")
        return result
    finally:
        if f is not None: os.close(f)
        os.close(d)

def held_read_windows(path):
    # The reviewed hosted parent retains an actual FileShare.Read handle to
    # the exact local archive across this bounded parser and its readback.
    need(sys.platform=="win32" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted"
         and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450"
         and os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub"
         and os.environ.get("GITHUB_REF")=="refs/heads/ci/v060-windows-electron-vendor-data-ps-continuation-20261225"
         and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","hosted-context")
    run=os.environ.get("GITHUB_RUN_ID","")
    temp=os.environ.get("RUNNER_TEMP","")
    need(re.fullmatch(r"[1-9][0-9]{0,20}",run) is not None and os.path.isabs(temp),"hosted-context")
    parent=os.path.join(temp,"HubElectronVendorData-"+run)
    expected=os.path.join(parent,"electron-v44.5.1-win32-x64.zip")
    need(os.path.isabs(path) and os.path.normcase(os.path.abspath(path))==os.path.normcase(os.path.abspath(expected))
         and os.path.normcase(os.path.realpath(path))==os.path.normcase(os.path.abspath(path)),"custody-name")
    def plain(name,directory=False):
        v=os.stat(name,follow_symlinks=False)
        need(not v.st_file_attributes&stat.FILE_ATTRIBUTE_REPARSE_POINT
             and (stat.S_ISDIR(v.st_mode) if directory else stat.S_ISREG(v.st_mode)),"custody-file")
        return v
    def key(v):
        return (v.st_dev,v.st_ino,v.st_mode,v.st_nlink,v.st_size,v.st_mtime_ns,v.st_ctime_ns)
    ds=plain(parent,True)
    before=plain(path)
    with open(path,"rb",buffering=0) as f:
        initial=os.fstat(f.fileno())
        need(key(initial)==key(before) and initial.st_nlink==1 and initial.st_size==ZIP_SIZE,"custody-file")
        raw=bytearray()
        while len(raw)<ZIP_SIZE:
            p=f.read(min(CHUNK,ZIP_SIZE-len(raw)))
            need(bool(p),"archive-read")
            raw.extend(p)
        need(f.read(1)==b"","archive-read")
        result=receipt(raw)[2]
        need(key(os.fstat(f.fileno()))==key(initial) and key(plain(path))==key(initial)
             and key(plain(parent,True))==key(ds),"custody-recheck")
    return result

def main():
    need(len(sys.argv)==2 or len(sys.argv)==3 and sys.argv[1]=="--hosted","args")
    result=held_read(sys.argv[1]) if len(sys.argv)==2 else held_read_windows(sys.argv[2])
    print("HUB_ELECTRON_VENDOR_DATA_OK "+json.dumps(result,sort_keys=True,separators=(",",":")),flush=True)

if __name__=="__main__":
    try:
        main()
    except Refused as exc:
        print("HUB_ELECTRON_VENDOR_DATA_REFUSED phase="+str(exc),flush=True)
        sys.exit(1)
    except (OSError,ValueError,OverflowError,struct.error,zlib.error):
        print("HUB_ELECTRON_VENDOR_DATA_REFUSED phase=io-or-format",flush=True)
        sys.exit(1)
