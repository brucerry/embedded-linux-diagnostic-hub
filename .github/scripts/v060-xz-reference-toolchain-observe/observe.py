"""Dormant fixed stock Linux toolchain named-byte/ELF observation. No execution."""
import hashlib
import json
import os
import posixpath
import re
import stat
import struct
ACTIVE = False
ANCESTRY_ACTIVE = False
PARTIAL_ACTIVE = True
PARTIAL_PRESENT=("cc","gcc","gcc13","cc1-13","collect2-13","lto-plugin-13","as","ld","ar","ranlib","python3","loader","libc-runtime","crt-start","crt-init","crt-fini","crt-gcc-start","crt-gcc-end","libgcc-static","libc-link-script","libc-static","header-stdio","header-stdint","header-stdlib","header-string","header-assert","header-limits","header-libc-start","header-gcc-stdint","header-gcc-limits","cmake-local-module",)
PARTIAL_EXCLUDED={"cmake-distro":("absent",None),"ninja-distro":("absent",None),
                  "cmake-local":("refused","dir-ancestor-2-group-write"),
                  "ninja-local":("refused","dir-ancestor-2-group-write"),
                  "cmake-distro-module":("refused","dir-ancestor-1-group-write")}
PARTIAL_IMAGE="20261129.29.1"
CAP=64*1024*1024
TOTAL=256*1024*1024
DIR=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC
FILE=os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK
ROLES=(
 ("cc","/usr/bin/cc","elf"),("gcc","/usr/bin/gcc","elf"),
 ("gcc13","/usr/bin/gcc-13","elf"),("cc1-13","/usr/libexec/gcc/x86_64-linux-gnu/13/cc1","elf"),
 ("collect2-13","/usr/libexec/gcc/x86_64-linux-gnu/13/collect2","elf"),
 ("lto-plugin-13","/usr/lib/gcc/x86_64-linux-gnu/13/liblto_plugin.so","elf"),
 ("as","/usr/bin/as","elf"),("ld","/usr/bin/ld","elf"),
 ("ar","/usr/bin/ar","elf"),("ranlib","/usr/bin/ranlib","elf"),
 ("python3","/usr/bin/python3","elf"),
 ("cmake-distro","/usr/bin/cmake","elf"),("cmake-local","/usr/local/bin/cmake","elf"),
 ("ninja-distro","/usr/bin/ninja","elf"),("ninja-local","/usr/local/bin/ninja","elf"),
 ("loader","/lib64/ld-linux-x86-64.so.2","elf"),
 ("libc-runtime","/usr/lib/x86_64-linux-gnu/libc.so.6","elf"),
 ("crt-start","/usr/lib/x86_64-linux-gnu/Scrt1.o","bytes"),
 ("crt-init","/usr/lib/x86_64-linux-gnu/crti.o","bytes"),
 ("crt-fini","/usr/lib/x86_64-linux-gnu/crtn.o","bytes"),
 ("crt-gcc-start","/usr/lib/gcc/x86_64-linux-gnu/13/crtbeginS.o","bytes"),
 ("crt-gcc-end","/usr/lib/gcc/x86_64-linux-gnu/13/crtendS.o","bytes"),
 ("libgcc-static","/usr/lib/gcc/x86_64-linux-gnu/13/libgcc.a","bytes"),
 ("libc-link-script","/usr/lib/x86_64-linux-gnu/libc.so","bytes"),
 ("libc-static","/usr/lib/x86_64-linux-gnu/libc.a","bytes"),
 ("header-stdio","/usr/include/stdio.h","bytes"),
 ("header-stdint","/usr/include/stdint.h","bytes"),
 ("header-stdlib","/usr/include/stdlib.h","bytes"),
 ("header-string","/usr/include/string.h","bytes"),
 ("header-assert","/usr/include/assert.h","bytes"),
 ("header-limits","/usr/include/limits.h","bytes"),
 ("header-libc-start","/usr/include/x86_64-linux-gnu/bits/libc-header-start.h","bytes"),
 ("header-gcc-stdint","/usr/lib/gcc/x86_64-linux-gnu/13/include/stdint.h","bytes"),
 ("header-gcc-limits","/usr/lib/gcc/x86_64-linux-gnu/13/include/limits.h","bytes"),
 ("cmake-local-module","/usr/local/share/cmake-3.31/Modules/CMakeDetermineCCompiler.cmake","bytes"),
 ("cmake-distro-module","/usr/share/cmake-3.28/Modules/CMakeDetermineCCompiler.cmake","bytes"),
)
PACKAGES=frozenset(("gcc","gcc-13","gcc-13-x86-64-linux-gnu","cpp-13","cpp-13-x86-64-linux-gnu",
 "binutils","binutils-x86-64-linux-gnu","libc6","libc6-dev","libgcc-13-dev",
 "python3","python3.12","python3.12-minimal","cmake","ninja-build"))
LIBEXEC={"cc1-13":"/usr/libexec/gcc/x86_64-linux-gnu/13/cc1",
         "collect2-13":"/usr/libexec/gcc/x86_64-linux-gnu/13/collect2",
         "lto-plugin-13":"/usr/libexec/gcc/x86_64-linux-gnu/13/liblto_plugin.so"}
class Refusal(Exception): pass
def need(x,stage):
    if not x: raise Refusal(stage)
def stamp(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def parent_ok(s,role,stage):
    phase="role-"+role+"-dir-"+stage+"-"
    need(stat.S_ISDIR(s.st_mode),phase+"not-dir")
    need(s.st_uid==0,phase+"owner")
    need((s.st_mode&0o7000)==0,phase+"special-mode")
    need((s.st_mode&0o0020)==0,phase+"group-write")
    need((s.st_mode&0o0002)==0,phase+"other-write")
def namesafe(p):
    return type(p) is str and len(p)<=512 and bool(re.fullmatch(r"/[A-Za-z0-9_.+/-]+",p))
def permitted(p,role):
    return namesafe(p) and posixpath.normpath(p)==p and (
      p.startswith(("/usr/bin/","/usr/local/bin/","/usr/lib/","/usr/lib64/","/usr/local/lib/",
                    "/usr/include/","/usr/share/cmake-","/usr/local/share/cmake-",
                    "/lib/","/lib64/","/etc/alternatives/")) or
      p in ("/etc/os-release","/var/lib/dpkg/status") or
      (role in LIBEXEC and p==LIBEXEC[role]))
def named(fd,n):
    return os.stat(n,dir_fd=fd,follow_symlinks=False)
def close_all(fds):
    ok=True
    for f in reversed(fds):
        try: os.close(f)
        except OSError: ok=False
    need(ok,"close")
def capture_named(kind,phase,role,d,n,s,ds,p,i,chain,topology,raw_link=None,derived=None):
    need(ds==stamp(os.fstat(d)) and stamp(s)==stamp(named(d,n)),"capture-identity")
    if raw_link is not None:
        need(os.readlink(n,dir_fd=d)==raw_link,"capture-link")
    need(ds==stamp(os.fstat(d)) and stamp(s)==stamp(named(d,n)),"capture-identity")
    return (kind,role,phase,p,i,n,ds,stamp(s),tuple(chain),tuple(topology),raw_link,derived)
def locate(path,cap,role,metadata_only=False,expected_metadata=None):
    need(permitted(path,role),"fixed-path")
    if expected_metadata is not None:
        need(PARTIAL_ACTIVE and not ACTIVE and not ANCESTRY_ACTIVE and not metadata_only
             and role in PARTIAL_PRESENT and type(expected_metadata) is tuple
             and len(expected_metadata)==12 and expected_metadata[:3]==("present",role,""),
             "partial-open-gate")
    chain=[];visited={path};topology=[];p=path
    while True:
        need(len(chain)<=8 and permitted(p,role),"link-scope")
        parts=p.split("/")[1:];fds=[];redirect=None;finalfd=None
        try:
            d=os.open("/",DIR);fds.append(d)
            rs=os.fstat(d)
            try: parent_ok(rs,role,"root")
            except Refusal as e:
                if not metadata_only: raise
                need(stamp(rs)==stamp(os.fstat(d))==stamp(os.stat("/",follow_symlinks=False)),
                     "capture-root")
                return ("refused",role,str(e),p,-1,"/",stamp(rs),stamp(rs),
                        tuple(chain),tuple(topology),None,None)
            topology.append(("/",stamp(os.fstat(d))))
            for i,n in enumerate(parts):
                need(n not in ("",".",".."),"path")
                ds=stamp(os.fstat(d))
                try: s=named(d,n)
                except FileNotFoundError:
                    need(not chain and ds==stamp(os.fstat(d)),"missing-parent")
                    try: named(d,n)
                    except FileNotFoundError:
                        if not metadata_only: return None
                        need(ds==stamp(os.fstat(d)),"capture-absence-parent")
                        return ("absent",role,"",p,i,n,ds,None,tuple(chain),
                                tuple(topology),None,None)
                    raise Refusal("missing-contradiction")
                if stat.S_ISLNK(s.st_mode):
                    if not (s.st_uid==0 and len(chain)<8):
                        if metadata_only:
                            return capture_named("refused","link-owner",role,d,n,s,ds,p,i,chain,topology)
                        raise Refusal("link-owner")
                    target=os.readlink(n,dir_fd=d)
                    need(type(target) is str and 0<len(target)<=256 and
                         bool(re.fullmatch(r"[A-Za-z0-9_.+/-]+",target))
                         and stamp(s)==stamp(named(d,n)) and ds==stamp(os.fstat(d)),"link")
                    raw_target=target
                    before="/"+"/".join(parts[:i])
                    target=posixpath.normpath(target if target.startswith("/") else posixpath.join(before,target))
                    redirect=posixpath.normpath(posixpath.join(target,*parts[i+1:]))
                    if not permitted(redirect,role):
                        category=("hosted-toolcache" if redirect.startswith("/opt/hostedtoolcache/") else
                                  "opt" if redirect.startswith("/opt/") else
                                  "runner-home" if redirect.startswith("/home/runner/") else "outside-other")
                        phase="role-"+role+"-link-target-"+category
                        if metadata_only:
                            return capture_named("refused",phase,role,d,n,s,ds,p,i,chain,topology,
                                                 raw_target,redirect)
                        raise Refusal(phase)
                    if redirect in visited:
                        phase="role-"+role+"-link-target-cycle"
                        if metadata_only:
                            return capture_named("refused",phase,role,d,n,s,ds,p,i,chain,topology,
                                                 raw_target,redirect)
                        raise Refusal(phase)
                    visited.add(redirect)
                    entry=(p,"/"+"/".join(parts[:i+1]),stamp(s),target)
                    chain.append(entry+(raw_target,) if metadata_only or expected_metadata is not None else entry);break
                if i+1<len(parts):
                    try: parent_ok(s,role,"ancestor-"+str(i))
                    except Refusal as e:
                        if not metadata_only: raise
                        return capture_named("refused",str(e),role,d,n,s,ds,p,i,chain,topology)
                    a=os.open(n,DIR,dir_fd=d);fds.append(a)
                    need(stamp(s)==stamp(os.fstat(a))==stamp(named(d,n)) and
                         ds==stamp(os.fstat(d)),"directory-identity")
                    topology.append(("/"+"/".join(parts[:i+1]),stamp(s)));d=a;continue
                if not (role not in LIBEXEC or p==LIBEXEC[role]):
                    phase="role-"+role+"-libexec-canonical"
                    if metadata_only:
                        return capture_named("refused",phase,role,d,n,s,ds,p,i,chain,topology)
                    raise Refusal(phase)
                if not (stat.S_ISREG(s.st_mode) and s.st_uid==0 and s.st_nlink>=1 and
                        0<s.st_size<=cap and (s.st_mode&0o7022)==0):
                    if metadata_only:
                        return capture_named("refused","file",role,d,n,s,ds,p,i,chain,topology)
                    raise Refusal("file")
                if metadata_only:
                    return capture_named("present","",role,d,n,s,ds,p,i,chain,topology)
                if expected_metadata is not None:
                    need(capture_named("present","",role,d,n,s,ds,p,i,chain,topology)==expected_metadata,
                         "partial-preopen-identity")
                f=os.open(n,FILE,dir_fd=d)
                try:
                    need(stamp(s)==stamp(os.fstat(f))==stamp(named(d,n)) and
                         ds==stamp(os.fstat(d)),"file-identity")
                    finalfd=f
                    return (p,(tuple(chain),tuple(topology)),f,stamp(s))
                except BaseException:
                    os.close(f);raise
        finally:
            try: close_all(fds)
            except BaseException:
                if finalfd is not None: os.close(finalfd)
                raise
        need(redirect is not None,"link-resolution")
        p=redirect
def pread_exact(fd,off,n,size):
    need(type(off) is int and type(n) is int and 0<=off<=size and 0<=n<=size-off
         and n<=1048576,"range")
    b=os.pread(fd,n,off)
    need(len(b)==n,"pread")
    return b
def hash_file(fd,size):
    h=hashlib.sha256();offset=0
    while offset<size:
        q=pread_exact(fd,offset,min(1048576,size-offset),size);offset+=len(q);h.update(q)
    need(os.pread(fd,1,size)==b"","sentinel")
    return h.hexdigest()
def elf(fd,size,role):
    h=pread_exact(fd,0,64,size)
    need(h[:7]==b"\x7fELF\x02\x01\x01" and h[7] in (0,3),"elf-ident")
    typ,machine,version,entry,phoff,shoff,flags,ehsize,phsz,phnum,shsz,shnum,shstr=struct.unpack_from("<HHIQQQIHHHHHH",h,16)
    need(typ in (2,3) and machine==62 and version==1 and ehsize==64
         and phsz==56 and 1<=phnum<=128,"elf-header")
    ph=pread_exact(fd,phoff,phnum*56,size);loads=[];dyn=[];inter=[]
    for i in range(phnum):
        t,fl,off,va,pa,fs,ms,al=struct.unpack_from("<IIQQQQQQ",ph,i*56)
        need(off<=size and fs<=size-off and va+ms<1<<64,"elf-segment")
        if t==1:
            need(fs<=ms,"elf-load")
            loads.append((off,va,fs,ms))
        elif t==2: dyn.append((off,va,fs))
        elif t==3: inter.append((off,fs))
    need(1<=len(loads)<=32 and len(dyn)<=1 and len(inter)<=1,"elf-roster")
    interpreter=None
    if inter:
        off,n=inter[0];need(2<=n<=128,"elf-interp-size")
        b=pread_exact(fd,off,n,size)
        need(b.endswith(b"\0") and b.count(b"\0")==1,"elf-interp-frame")
        interpreter=b[:-1].decode("ascii")
        need(interpreter=="/lib64/ld-linux-x86-64.so.2","elf-interp")
    def translate(va,n):
        good=[]
        for o,v,fs,ms in loads:
            if va<v+ms and v<va+n:
                need(va>=v and va+n<=v+fs,"elf-partial-map")
                good.append(o+va-v)
        need(len(good)==1,"elf-map")
        return good[0]
    needed=[];rpath=False;runpath=False
    if dyn:
        off,va,n=dyn[0];need(16<=n<=32768 and n%16==0 and translate(va,n)==off,"elf-dyn-cap")
        b=pread_exact(fd,off,n,size);strtab=[];strsize=[];raw=[];end=False
        for i in range(0,n,16):
            t,v=struct.unpack_from("<qQ",b,i)
            if t==0:end=True;break
            if t==1:raw.append(v)
            elif t==5:strtab.append(v)
            elif t==10:strsize.append(v)
            elif t==15:rpath=True
            elif t==29:runpath=True
        phase="role-"+role+"-elf-dyn-"
        need(end,phase+"no-null")
        need(len(raw)<=64,phase+"needed-cap")
        need(len(strtab)==1,phase+"strtab-count")
        need(len(strsize)==1,phase+"strsize-count")
        need(strsize[0]>0,phase+"strsize-zero")
        if role=="cc1-13":
            extent=strsize[0];address=strtab[0]
            need(extent<=size,phase+"strsize-cap")
            need(address<=((1<<64)-1)-extent,phase+"strtab-range")
            base=translate(address,extent)
            need(0<=base<=size and extent<=size-base,phase+"strtab-file-range")
            for v in raw:
                need(0<=v<extent,"elf-name-offset")
                name_bytes=pread_exact(fd,base+v,min(129,extent-v),size)
                stop=name_bytes.find(b"\0")
                need(stop>0,"elf-name-frame")
                name=name_bytes[:stop].decode("ascii")
                need(bool(re.fullmatch(r"[A-Za-z0-9_.+-]{1,128}",name)) and name not in needed,"elf-name")
                needed.append(name)
        else:
            need(strsize[0]<=1048576,phase+"strsize-cap")
            bs=pread_exact(fd,translate(strtab[0],strsize[0]),strsize[0],size)
            for v in raw:
                need(v<len(bs),"elf-name-offset")
                stop=bs.find(b"\0",v,min(v+129,len(bs)))
                need(stop>v,"elf-name-frame")
                name=bs[v:stop].decode("ascii")
                need(bool(re.fullmatch(r"[A-Za-z0-9_.+-]{1,128}",name)) and name not in needed,"elf-name")
                needed.append(name)
    result={"type":typ,"interpreter":interpreter,"needed":needed,
            "rpathPresent":rpath,"runpathPresent":runpath,"loaderResolutionProved":False}
    if role=="cc1-13" and dyn:
        result["dynamicStringTableBytes"]=strsize[0]
        result["neededNamesBoundedSliceOnly"]=True
    return result
def observe(imageos,imageversion):
    need(ACTIVE,"dormant")
    need(os.name=="posix" and os.getuid()!=0 and imageos=="ubuntu24" and
         bool(re.fullmatch(r"[0-9]{8}\.[0-9]+\.[0-9]+",imageversion)),"runner-image")
    fds=[];items=[];notes=[];missing=[];total=0;unique={}
    try:
        for name,path,kind in ROLES:
            r=locate(path,CAP,name)
            if r is None:
                need(name not in LIBEXEC,"role-"+name+"-libexec-missing")
                missing.append((name,path));notes.append({"role":name,"present":False});continue
            canonical,chain,fd,st=r;fds.append(fd);size=st[6]
            key=(st[0],st[1])
            if key not in unique:
                total+=size;need(total<=TOTAL,"total")
                unique[key]=(size,hash_file(fd,size))
            size0,sha=unique[key];need(size==size0 and st==stamp(os.fstat(fd)),"first-hash")
            q={"role":name,"present":True,"canonicalSystemPath":canonical,"symlinks":len(chain[0]),
               "bytes":size,"sha256":sha}
            if kind=="elf":q["elf"]=elf(fd,size,name)
            items.append((name,path,canonical,chain,fd,st,sha));notes.append(q)
        # Only fixed public system release and selected stock package status fields.
        osr=locate("/etc/os-release",32768,"os-release")
        need(osr is not None,"stock-metadata");fds.append(osr[2])
        ds=locate("/var/lib/dpkg/status",16*1024*1024,"dpkg-status")
        need(ds is not None,"stock-metadata");fds.append(ds[2])
        meta=[]
        for label,path,r in (("os-release","/etc/os-release",osr),("dpkg-status","/var/lib/dpkg/status",ds)):
            can,ch,fd,st=r;size=st[6];sha=hash_file(fd,size)
            meta.append((label,path,can,ch,fd,st,sha));need(st==stamp(os.fstat(fd)),"metadata-first")
        os_text=pread_exact(osr[2],0,osr[3][6],osr[3][6]).decode("utf-8")
        version={};wanted={"ID","VERSION_ID","VERSION_CODENAME"}
        for line in os_text.splitlines():
            k,sep,v=line.partition("=")
            if sep and k in wanted:
                need(k not in version,"os-duplicate")
                if len(v)>=2 and v[0]==v[-1]=='"':v=v[1:-1]
                need(bool(re.fullmatch(r"[A-Za-z0-9_.-]+",v)),"os-field");version[k]=v
        need(version=={"ID":"ubuntu","VERSION_ID":"24.04","VERSION_CODENAME":"noble"},"os-version")
        status_size=ds[3][6]
        db=b"".join(pread_exact(ds[2],i,min(1048576,status_size-i),status_size) for i in range(0,status_size,1048576)).decode("utf-8")
        pkg=[];seen=set()
        for record in db.split("\n\n"):
            fields={}
            for line in record.splitlines():
                k,sep,v=line.partition(": ")
                if sep and k in ("Package","Architecture","Version","Status"):
                    need(k not in fields,"package-duplicate");fields[k]=v
            if fields.get("Package") not in PACKAGES:continue
            if fields.get("Architecture") not in ("amd64","all"):continue
            need(set(fields)=={"Package","Architecture","Version","Status"} and
                 fields["Status"]=="install ok installed" and
                 bool(re.fullmatch(r"[A-Za-z0-9.+:~_-]{1,128}",fields["Version"])),"package-field")
            a=(fields["Package"],fields["Architecture"]);need(a not in seen,"package-duplicate");seen.add(a)
            pkg.append({"name":a[0],"arch":a[1],"version":fields["Version"]})
        need(len(pkg)<=30,"package-cap")
        for role,path,canonical,chain,fd,st,sha in items+meta:
            need(st==stamp(os.fstat(fd)) and hash_file(fd,st[6])==sha and st==stamp(os.fstat(fd)),"held-recheck")
            fresh=locate(path,16*1024*1024 if role=="dpkg-status" else 32768 if role=="os-release" else CAP,role)
            need(fresh is not None,"fresh-missing")
            nc,nch,nfd,nst=fresh
            try: need(nc==canonical and nch==chain and nst==st and stamp(os.fstat(nfd))==st,"fresh-identity")
            finally: os.close(nfd)
        for role,path in missing:
            fresh=locate(path,CAP,role)
            if fresh is not None:
                os.close(fresh[2]);raise Refusal("missing-changed")
        receipt={"imageOS":imageos,"imageVersion":imageversion,"os":version,
                 "candidateRoles":len(ROLES),"present":len(items),"uniqueFiles":len(unique),
                 "uniqueFileBytes":total,"packageMetadata":pkg,"roles":notes,
                 "metadataSHA256":{x[0]:x[-1] for x in meta},
                 "heldRecheck":True,"runtimeExecuted":False,"compilerExecuted":False,
                 "packageSignatureVerified":False,"toolchainProvenance":False,
                 "loaderResolutionProved":False,"fullHeaderClosure":False,
                 "configure":False,"compile":False,"fixture":False,"release":False}
    finally:close_all(fds)
    return receipt

def ancestry_preflight(imageos,imageversion,partial=False):
    need(not ACTIVE and ((ANCESTRY_ACTIVE and not PARTIAL_ACTIVE and partial is False) or
         (PARTIAL_ACTIVE and not ANCESTRY_ACTIVE and partial is True)),"ancestry-dormant")
    need(os.name=="posix" and os.getuid()!=0 and imageos=="ubuntu24" and
         bool(re.fullmatch(r"[0-9]{8}\.[0-9]+\.[0-9]+",imageversion)),"runner-image")
    need(len(ROLES)==36 and len({x[0] for x in ROLES})==36,"fixed-roles")
    notes=[];refused=0;absent=0;present=0;snapshots={}
    for role,path,kind in ROLES:
        try:
            result=locate(path,CAP,role,metadata_only=True)
            fresh=locate(path,CAP,role,metadata_only=True)
            need(type(result) is tuple and len(result)==12 and result[1]==role and
                 type(fresh) is tuple and result==fresh,"ancestry-recheck-"+role)
        except BaseException:
            raise Refusal("ancestry-abort-"+role) from None
        if partial:snapshots[role]=result
        state,_,phase,*_=result
        if state=="absent" and phase=="":
            if role in LIBEXEC:
                refused+=1;notes.append({"role":role,"state":"refused","reason":"libexec-missing"})
            else:
                absent+=1;notes.append({"role":role,"state":"absent"})
        elif state=="present" and phase=="":
            present+=1;notes.append({"role":role,"state":"metadata-present"})
        elif state=="refused":
            prefix="role-"+role+"-";category=None
            if phase.startswith(prefix):
                p=phase[len(prefix):]
                if re.fullmatch(r"dir-(?:root|ancestor-[0-9]{1,3})-(?:not-dir|owner|special-mode|group-write|other-write)",p) or p in ("link-target-hosted-toolcache","link-target-opt","link-target-runner-home","link-target-outside-other","link-target-cycle","libexec-canonical"):
                    category=p
            elif phase in ("link-owner","file"):
                category=phase
            # Every accumulated refusal above returned an exact typed tuple after
            # repeat named/held-parent checks and normal descriptor closure, then
            # independently repeated byte-for-byte the same observation.
            need(category is not None,"ancestry-abort-"+role)
            refused+=1;notes.append({"role":role,"state":"refused","reason":category})
        else:
            raise Refusal("ancestry-abort-"+role)
    need(len(notes)==36 and refused+absent+present==36,"ancestry-count")
    receipt={"imageOS":imageos,"imageVersion":imageversion,"roles":notes,
            "candidateRoles":36,"metadataPresent":present,"absent":absent,"refused":refused,
            "normalDescriptorClosure":True,"exactTypedRepeatForEveryRole":True,"ancestryOnly":True,
            "finalFileContentRead":False,"finalFileDescriptorHeld":False,"stockMetadataRead":False,
            "toolchainProvenance":False,"loaderResolutionProved":False,
            "configure":False,"compile":False,"fixture":False,"qualification":False,"release":False}
    if partial:return receipt,snapshots
    return receipt

def observe_partial31(imageos,imageversion):
    need(PARTIAL_ACTIVE and not ACTIVE and not ANCESTRY_ACTIVE,"partial-dormant")
    need(imageos=="ubuntu24" and imageversion==PARTIAL_IMAGE,"partial-image")
    need(len(PARTIAL_PRESENT)==31 and len(set(PARTIAL_PRESENT))==31
         and set(PARTIAL_PRESENT).isdisjoint(PARTIAL_EXCLUDED)
         and set(PARTIAL_PRESENT)|set(PARTIAL_EXCLUDED)=={x[0] for x in ROLES},
         "partial-role-roster")
    pre,snapshots=ancestry_preflight(imageos,imageversion,partial=True)
    expected=[]
    for name,path,kind in ROLES:
        if name in PARTIAL_PRESENT:
            expected.append({"role":name,"state":"metadata-present"})
        else:
            state,reason=PARTIAL_EXCLUDED[name]
            row={"role":name,"state":state}
            if reason is not None:row["reason"]=reason
            expected.append(row)
    need(pre["roles"]==expected and pre["metadataPresent"]==31 and pre["absent"]==2
         and pre["refused"]==3 and pre["exactTypedRepeatForEveryRole"] is True
         and pre["normalDescriptorClosure"] is True and pre["finalFileContentRead"] is False
         and pre["qualification"] is False and set(snapshots)=={x[0] for x in ROLES},
         "partial-exact36-state")
    fds=[];items=[];notes=[];total=0;unique={}
    try:
        for name,path,kind in ROLES:
            if name not in PARTIAL_PRESENT:continue
            snap=snapshots[name]
            need(type(snap) is tuple and len(snap)==12 and snap[:3]==("present",name,""),
                 "partial-snapshot")
            need(locate(path,CAP,name,metadata_only=True)==snap,"partial-immediate-recheck")
            r=locate(path,CAP,name,expected_metadata=snap)
            need(r is not None,"partial-open-missing")
            canonical,chain,fd,st=r;fds.append(fd)
            need(canonical==snap[3] and chain==(snap[8],snap[9]) and st==snap[7]
                 and st==stamp(os.fstat(fd)),"partial-open-snapshot")
            size=st[6];key=(st[0],st[1])
            if key not in unique:
                total+=size;need(total<=TOTAL,"total")
                unique[key]=(size,hash_file(fd,size))
            size0,sha=unique[key];need(size==size0 and st==stamp(os.fstat(fd)),"first-hash")
            q={"role":name,"present":True,"canonicalSystemPath":canonical,"symlinks":len(chain[0]),
               "bytes":size,"sha256":sha}
            if kind=="elf":q["elf"]=elf(fd,size,name)
            items.append((name,path,canonical,chain,fd,st,sha,snap));notes.append(q)
        need(len(items)==31 and tuple(x[0] for x in items)==PARTIAL_PRESENT,"partial-closure")
        for role,path,canonical,chain,fd,st,sha,snap in items:
            need(st==stamp(os.fstat(fd)) and hash_file(fd,st[6])==sha
                 and st==stamp(os.fstat(fd)),"held-recheck")
            need(locate(path,CAP,role,metadata_only=True)==snap,"partial-final-metadata")
            fresh=locate(path,CAP,role,expected_metadata=snap)
            need(fresh is not None,"fresh-missing")
            nc,nch,nfd,nst=fresh
            try:need(nc==canonical and nch==chain and nst==st and stamp(os.fstat(nfd))==st,"fresh-identity")
            finally:os.close(nfd)
        receipt={"imageOS":imageos,"imageVersion":imageversion,"priorExact36StateRepeat":True,
                 "partialRoles":31,"excludedRoles":[row for row in expected if row["role"] in PARTIAL_EXCLUDED],
                 "uniqueFiles":len(unique),"uniqueFileBytes":total,"roles":notes,
                 "exactTypedMetadataPreopen":True,"heldRecheck":True,
                 "fullObserverActive":False,"stockMetadataRead":False,
                 "runtimeExecuted":False,"compilerExecuted":False,"packageSignatureVerified":False,
                 "toolchainProvenance":False,"loaderResolutionProved":False,"fullHeaderClosure":False,
                 "configure":False,"compile":False,"fixture":False,"qualification":False,"release":False}
    finally:close_all(fds)
    return receipt
