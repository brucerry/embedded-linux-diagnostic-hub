#!/usr/bin/env python3
# Dormant stock xz and loader metadata-only observation on disposable hosted runner.
# No network, native loader or xz invocation, decoder import, artifact or mutation.
import hashlib, os, re, stat, struct, sys, time

OWNER_APPROVED=True
BRANCH="refs/heads/ci/v060-public-nsis-xz-stock-metadata-20261228"
XZ="/usr/bin/xz"
BASE="/usr/lib/x86_64-linux-gnu"
LIBALIAS=BASE+"/liblzma.so.5"
LIB=BASE+"/liblzma.so.5.8.3"
LIBC=BASE+"/libc.so.6"
LOADER=BASE+"/ld-linux-x86-64.so.2"
INTERP="/lib64/ld-linux-x86-64.so.2"
STATUS="/var/lib/dpkg/status"
CACHE="/etc/ld.so.cache"
DEADLINE=None
phase="authorization"
providerOwners=[]
providerFacts={}
providerAliases={}
role_index=0

class Refused(Exception):
    def __init__(self,code):self.code=code
def need(ok,code="grammar"):
    if not ok:raise Refused(code)
def remaining():
    x=DEADLINE-time.monotonic()
    need(x>0,"deadline")
    return x

def pfacts(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid,st.st_nlink,st.st_size,st.st_ctime_ns,st.st_mtime_ns)
def protected(path,leaflink=False):
    need(path.startswith("/") and os.path.normpath(path)==path,"provider-path")
    parts=path.split("/")[1:]
    for i in range(len(parts)+1):
        q="/"+"/".join(parts[:i]);s=os.lstat(q)
        link=leaflink and i==len(parts)
        need(s.st_uid==0 and s.st_gid==0 and (link or not s.st_mode&0o022),"provider-owner")
        if link:need(stat.S_ISLNK(s.st_mode),"provider-alias")
        else:
            need(not stat.S_ISLNK(s.st_mode) and (i==len(parts) or stat.S_ISDIR(s.st_mode)),"provider-parent")
            need(not any(x in ("system.posix_acl_access","system.posix_acl_default","security.capability") for x in os.listxattr(q,follow_symlinks=False)),"provider-acl")
    return s
def stock_read(path,cap):
    remaining()
    before=protected(path)
    need(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and 0<before.st_size<=cap,"provider-file")
    o={"fd":None,"attempt":False,"path":path};providerOwners.append(o)
    o["attempt"]=True
    try:
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    except OSError:
        o["attempt"]=False;raise
    o["fd"]=fd
    try:
        need(pfacts(os.fstat(fd))==pfacts(before),"provider-open-parity")
        raw=bytearray()
        while len(raw)<before.st_size:
            remaining();b=os.read(fd,min(65536,before.st_size-len(raw)))
            need(bool(b),"provider-short");raw.extend(b)
        need(not os.read(fd,1) and pfacts(os.fstat(fd))==pfacts(before),"provider-eof")
    finally:
        os.close(fd);o["fd"]=None;o["attempt"]=False
    need(pfacts(protected(path))==pfacts(before),"provider-named-parity")
    pin=(pfacts(before),hashlib.sha256(raw).hexdigest())
    if path in providerFacts:need(providerFacts[path]==pin,"provider-recheck")
    else:providerFacts[path]=pin
    return bytes(raw)
def member(path,packages,cap):
    raw=stock_read(path,cap)
    rel=path[1:]
    candidates=[]
    for pkg in packages:
        base="/var/lib/dpkg/info/"+pkg
        try:os.lstat(base+".md5sums")
        except FileNotFoundError:continue
        candidates.append(base)
    need(len(candidates)==1,"provider-package-record")
    base=candidates[0]
    rows=stock_read(base+".md5sums",2*1048576).decode("ascii","strict").splitlines()
    hits=[r for r in rows if r.endswith("  "+rel)]
    need(len(hits)==1 and re.fullmatch(r"[0-9a-f]{32}  "+re.escape(rel),hits[0]) is not None and
         hashlib.md5(raw,usedforsecurity=False).hexdigest()==hits[0][:32],"provider-package-md5")
    roster=stock_read(base+".list",2*1048576).decode("utf-8","strict").splitlines()
    need(roster.count(path)==1,"provider-package-member")
    return raw

def fixed_alias(path,allowed):
    before=protected(path,True)
    target=os.readlink(path)
    need(target in allowed,"alias-target")
    need(pfacts(protected(path,True))==pfacts(before) and os.readlink(path)==target,"alias-parity")
    providerAliases[path]=(pfacts(before),target)
    return target

def establish_aliases():
    # Only fixed merged-usr aliases, no generic path search or recursive discovery.
    fixed_alias("/lib64",("usr/lib64",))
    protected("/usr/lib64")
    target=fixed_alias("/usr/lib64/ld-linux-x86-64.so.2",("../lib/x86_64-linux-gnu/ld-linux-x86-64.so.2","/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2","/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2"))
    if target.startswith("/lib/"):fixed_alias("/lib",("usr/lib",))
    need(pfacts(os.stat(INTERP))==pfacts(protected(LOADER)),"interp-target")
    fixed_alias(LIBALIAS,("liblzma.so.5.8.3",))
    need(pfacts(os.stat(LIBALIAS))==pfacts(protected(LIB)),"lib-target")

def selected_package_versions():
    raw=stock_read(STATUS,16*1048576)
    need(b"\x00" not in raw and b"\r" not in raw and raw.endswith(b"\n"),"status-shape")
    limits={"xz-utils":"5.8.3-1ubuntu0.1","liblzma5":"5.8.3-1ubuntu0.1","libc6":"2.43-2ubuntu2.8"}
    found={}
    blocks=raw.split(b"\n\n")
    need(len(blocks)<=100000,"status-block-cap")
    for block in blocks:
        remaining()
        if not block:continue
        need(len(block)<=1048576,"status-stanza-cap")
        lines=block.split(b"\n")
        package=[x[9:] for x in lines if x.startswith(b"Package: ")]
        if not any(x in (b"xz-utils",b"liblzma5",b"libc6") for x in package):continue
        need(len(package)==1,"status-package")
        name=package[0].decode("ascii","strict")
        need(name in limits,"status-package")
        def value(key):
            matches=[l[len(key):] for l in lines if l.startswith(key)]
            need(len(matches)==1,"status-field")
            return matches[0].decode("ascii","strict")
        arch=value(b"Architecture: ")
        # Other arch records are not selected. Only exact amd64 selected row admitted.
        if arch!="amd64":continue
        need(name not in found and value(b"Status: ")=="install ok installed","status-installed")
        version=value(b"Version: ")
        need(re.fullmatch(r"[0-9][0-9A-Za-z.+:~\-]{0,63}",version) is not None,"status-version-shape")
        found[name]=version
    need(set(found)==set(limits),"status-missing")
    print("HUB_NSIS_XZ_STOCK_VERSION xz="+found["xz-utils"]+" liblzma="+found["liblzma5"]+" libc="+found["libc6"]+" currentLocalMetadata=true network=false native=false",flush=True)
    need(found==limits,"status-version-mismatch")
    return found

def elf_observe(raw,needed,soname,interp_mode):
    need(len(raw)>=64 and raw[:7]==b"\x7fELF\x02\x01\x01","elf-magic")
    e=struct.unpack_from("<16sHHIQQQIHHHHHH",raw,0)
    need(e[1]==3 and e[2]==62 and e[3]==1 and e[8]==64 and e[9]==56 and 0<e[10]<=128 and 64<=e[5]<=len(raw) and 56*e[10]<=len(raw)-e[5],"elf-header")
    rows=[struct.unpack_from("<IIQQQQQQ",raw,e[5]+56*i) for i in range(e[10])]
    loads=[r for r in rows if r[0]==1];dyn=[r for r in rows if r[0]==2];interp=[r for r in rows if r[0]==3]
    need(loads and len(dyn)==1 and len(interp)<=1,"elf-roster")
    need((interp_mode=="required" and len(interp)==1) or (interp_mode=="absent" and not interp) or interp_mode=="optional","elf-interp-count")
    # Reject intersecting nonempty virtual memory and raw intervals, no WX.
    for r in loads:
        remaining()
        need(0<=r[5]<=r[6] and r[2]<=len(raw) and r[5]<=len(raw)-r[2] and r[3]+r[6]<1<<64 and not(r[1]&3==3),"elf-load")
        if r[7]>1:need(r[7]&(r[7]-1)==0 and r[2]%r[7]==r[3]%r[7],"elf-align")
    for index,r in enumerate(loads):
        for b in loads[index+1:]:
            if r[6] and b[6]:need(not(r[3]<b[3]+b[6] and b[3]<r[3]+r[6]),"elf-virtual-alias")
            if r[5] and b[5]:need(not(r[2]<b[2]+b[5] and b[2]<r[2]+r[5]),"elf-raw-alias")
    def mapped(a,n):
        need(0<n and a+n<1<<64,"elf-map-bound")
        hits=[r for r in loads if r[6] and a<r[3]+r[6] and r[3]<a+n]
        need(len(hits)==1 and hits[0][3]<=a and a+n<=hits[0][3]+hits[0][5],"elf-map")
        return hits[0][2]+a-hits[0][3]
    if interp:
        r=interp[0];n=r[5]
        need(n==len(INTERP)+1 and r[2]==mapped(r[3],n) and raw[r[2]:r[2]+n]==INTERP.encode("ascii")+b"\0","elf-interp")
    d=dyn[0];n=d[5]
    need(0<n<=65536 and n%16==0 and d[2]==mapped(d[3],n),"elf-dynamic")
    tags={};ended=False
    for off in range(d[2],d[2]+n,16):
        t,v=struct.unpack_from("<qQ",raw,off)
        if ended:
            need(t==0 and v==0,"elf-dynamic-tail")
            continue
        if t==0:
            need(v==0,"elf-dynamic-null");ended=True;continue
        need(t not in (15,29,0x6ffffefa,0x6ffffefb,0x6ffffefc,0x7ffffffd,0x7fffffff),"elf-search-tags")
        tags.setdefault(t,[]).append(v)
    need(ended and len(tags.get(5,[]))==len(tags.get(10,[]))==1,"elf-strtab")
    n=tags[10][0];need(0<n<=1048576,"elf-strtab-bound")
    off=mapped(tags[5][0],n);strings=raw[off:off+n]
    def name(v):
        need(v<n,"elf-name-offset")
        end=strings.find(b"\0",v,min(n,v+129))
        need(end>v,"elf-name-termination")
        val=strings[v:end].decode("ascii","strict")
        need(re.fullmatch(r"[A-Za-z0-9_.+-]{1,128}",val) is not None,"elf-name-shape")
        return val
    deps=[name(v) for v in tags.get(1,[])]
    need(len(deps)==len(set(deps)) and set(deps)==set(needed),"elf-dependency-roster")
    if soname is None:need(not tags.get(14),"elf-soname-absent")
    else:need(len(tags.get(14,[]))==1 and name(tags[14][0])==soname,"elf-soname")
    return len(deps),bool(interp)

def preloads_absent():
    try:os.lstat("/etc/ld.so.preload")
    except FileNotFoundError:return
    raise Refused("preload-present")
def recheck():
    for p,(facts,_) in tuple(providerFacts.items()):
        stock_read(p,facts[6])
    for p,(facts,target) in providerAliases.items():
        need(pfacts(protected(p,True))==facts and os.readlink(p)==target,"alias-recheck")
    need(pfacts(os.stat(INTERP))==providerFacts[LOADER][0] and pfacts(os.stat(LIBALIAS))==providerFacts[LIB][0],"alias-final-parity")
    preloads_absent()

def main():
    global phase,DEADLINE,role_index
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1,"owner")
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("GITHUB_REF")==BRANCH and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","context")
    need(sys.version_info[:3]==(3,14,4) and sys.executable=="/usr/bin/python3.14" and os.readlink("/proc/self/exe")=="/usr/bin/python3.14","python")
    need(not any(k.startswith("LD_") or k in ("GLIBC_TUNABLES","XZ_OPT","XZ_DEFAULTS","GCONV_PATH","LOCPATH","PYTHONPATH","PYTHONHOME") for k in os.environ),"environment")
    DEADLINE=time.monotonic()+90
    phase="packages"
    selected_package_versions()
    phase="aliases"
    preloads_absent();establish_aliases()
    stock_read(CACHE,2*1048576)
    phase="stock"
    roles=((XZ,("xz-utils:amd64","xz-utils"),2*1048576,("liblzma.so.5","libc.so.6"),None,"required"),
           (LIB,("liblzma5:amd64",),4*1048576,("libc.so.6",),"liblzma.so.5","absent"),
           (LIBC,("libc6:amd64",),8*1048576,("ld-linux-x86-64.so.2",),"libc.so.6","optional"),
           (LOADER,("libc6:amd64",),2*1048576,(),"ld-linux-x86-64.so.2","absent"))
    rows=[]
    for i,(path,packages,cap,needed,soname,imode) in enumerate(roles,1):
        role_index=i
        raw=member(path,packages,cap)
        count,ip=elf_observe(raw,needed,soname,imode)
        rows.append(str(i)+":"+str(len(raw))+":"+hashlib.sha256(raw).hexdigest()+":"+str(count)+":"+str(ip).lower())
    phase="recheck";role_index=0
    recheck()
    need(not any(o["attempt"] for o in providerOwners),"closure")
    remaining()
    print("HUB_NSIS_XZ_STOCK_METADATA_OK roles="+",".join(rows)+" selectedPackageParity=true fixedAliases=true staticElfClosure=true namedRecheck=true closureKnown=true loaderResolution=false nativeExecuted=false network=false decoderImported=false assetRead=false codeAdmission=false vendorTrust=false release=false",flush=True)
try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","packages","aliases","stock","recheck") else "unknown"
    category=e.code if type(e) is Refused else "io" if isinstance(e,OSError) else "grammar" if isinstance(e,(ValueError,UnicodeError,struct.error)) else "unexpected"
    print("HUB_NSIS_XZ_STOCK_METADATA_REFUSED phase="+safe_phase+" category="+category+" role="+str(role_index)+" closureKnown="+str(not any(o["attempt"] for o in providerOwners)).lower()+" loaderResolution=false nativeExecuted=false network=false assetRead=false codeAdmission=false vendorTrust=false release=false",flush=True)
    raise SystemExit(1)
