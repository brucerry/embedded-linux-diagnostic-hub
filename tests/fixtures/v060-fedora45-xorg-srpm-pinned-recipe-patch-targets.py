#!/usr/bin/env python3
# Dormant pinned public Fedora45 source RPM recipe observation only.
# One exact public SRPM read; no installation, macro execution, extraction or artifact.
import hashlib,http.client,ipaddress,io,json,os,re,socket,ssl,sys,time,stat,struct,importlib.machinery
import xml.etree.ElementTree as ET

OWNER_APPROVED=True
BRANCH="refs/heads/ci/v060-fedora45-xorg-srpm-pinned-recipe-patch-targets-20261228"
METALINK_HOST="mirrors.fedoraproject.org"
METALINK_PATH="/metalink?repo=updates-released-source-f45&arch=x86_64"
REPO_PATH="/pub/fedora/linux/updates/45/Everything/source/tree/"
MIRRORS=("dl.fedoraproject.org",)
REPO_MD=REPO_PATH+"repodata/repomd.xml"
PACKAGE="xorg-x11-server"
PACKAGE_VERSION="21.1.26"
PACKAGE_RELEASE="1.fc45"
PACKAGE_NAME="xorg-x11-server-21.1.26-1.fc45.src.rpm"
PACKAGE_HREF="Packages/x/"+PACKAGE_NAME
SRPM_BYTES=5149963
SRPM_SHA="e41843b764947b1862afd7162b7331f9782b3080a7e76a744b1d7e636edf3c7b"
SPEC="xorg-x11-server.spec"
ML="{http://www.metalinker.org/}"
RM="{http://linux.duke.edu/metadata/repo}"
CM="{http://linux.duke.edu/metadata/common}"
MAX_SMALL=1048576
MAX_COMPRESSED=16*1048576
MAX_OPEN=64*1048576
DEADLINE=None
REQUEST_END=None
phase="authorization"
attempted=[]
networkPending=False
class Refused(Exception):
    def __init__(self,code):self.code=code
def need(ok,code="grammar"):
    if not ok:raise Refused(code)
def remaining():
    now=time.monotonic()
    x=DEADLINE-now if REQUEST_END is None else min(DEADLINE,REQUEST_END)-now
    need(x>0,"deadline")
    return min(x,20.0)
class OneAddressHTTPS(http.client.HTTPSConnection):
    def connect(self):
        global phase
        phase="dns"
        need(self.host=="dl.fedoraproject.org" and self.port==443,"host")
        rows=socket.getaddrinfo(self.host,443,family=socket.AF_INET,type=socket.SOCK_STREAM,proto=socket.IPPROTO_TCP)
        need(1<=len(rows)<=16,"dns")
        addresses=[]
        for family,typ,proto,canon,addr in rows:
            need(family==socket.AF_INET and typ==socket.SOCK_STREAM and proto==socket.IPPROTO_TCP and addr[1]==443,"dns")
            ip=ipaddress.ip_address(addr[0]);need(ip.version==4 and ip.is_global and not ip.is_multicast,"dns")
            addresses.append(str(ip))
        chosen=sorted(set(addresses))[0]
        phase="tls"
        self.raw_owner=socket.socket(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP)
        raw=self.raw_owner
        try:
            raw.settimeout(remaining());raw.connect((chosen,443))
            need(raw.getpeername()==(chosen,443),"peer")
            self.sock=self._context.wrap_socket(raw,server_hostname=self.host)
            need(self.sock.getpeername()==(chosen,443),"peer")
        except BaseException:
            raw.close();raise
def dec(s,cap):
    need(type(s) is str and re.fullmatch(r"[1-9][0-9]{0,11}",s) is not None,"size")
    n=int(s);need(n<=cap,"size-cap");return n
def hexval(s,n):
    need(type(s) is str and re.fullmatch(r"[0-9a-f]{%d}"%n,s) is not None,"digest-shape")
    return s
def request(role,host,path,cap,context,expected=None):
    global phase,REQUEST_END,networkPending
    need(not networkPending,'prior-network-closure')
    need(role=="srpm" and not attempted,"request-once")
    need(host=="dl.fedoraproject.org" and path==REPO_PATH+PACKAGE_HREF and cap==expected==SRPM_BYTES,"route")
    attempted.append(role)
    REQUEST_END=min(DEADLINE,time.monotonic()+45)
    phase=role
    conn=OneAddressHTTPS(host,443,timeout=remaining(),context=context)
    r=None;body=bytearray();networkPending=True
    try:
        conn.request("GET",path,headers={"Accept-Encoding":"identity","User-Agent":"Hub-source-metadata-review/1"})
        r=conn.getresponse();phase=role
        headers=r.getheaders();need(len(headers)<=64,"http-headers")
        def values(name):return [v for k,v in headers if k.lower()==name]
        need(r.status==200 and not values("location") and values("content-encoding") in ([],["identity"]),"http-status")
        cl=values("content-length");te=values("transfer-encoding")
        need(len(cl)==1 and not te,"http-framing")
        n=dec(cl[0],cap);need(n==expected==SRPM_BYTES,"http-size")
        while True:
            timeout=remaining()
            if conn.sock is not None:conn.sock.settimeout(timeout)
            b=r.read1(min(65536,cap+1-len(body)))
            if not b:break
            body.extend(b);need(len(body)<=cap,"body-cap")
        # CPython read1 clamps the next positive request to zero at exact Content-Length;
        # it need not close its response file then. Require declared and library counts
        # exact for that framing, or actual terminal response closure for chunked.
        need((n is not None and r.length==0 and len(body)==n) or (n is None and r.isclosed()),"body-size")
        need((expected is None or len(body)==expected) and len(body)>0,"body-size")
    finally:
        try:
            if r is not None:r.close()
        finally:
            conn.close()
        raw_owner=getattr(conn,'raw_owner',None)
        need((r is None or r.isclosed()) and conn.sock is None and (raw_owner is None or raw_owner.fileno()==-1),"http-close")
        networkPending=False
    need(r is not None and r.isclosed(),"http-response")
    remaining();REQUEST_END=None
    return bytes(body)
def xml_bytes(b):
    # Require UTF8; refuse non-UTF8 encodings, declarations of entities, DTD, XInclude.
    need(b and b"\x00" not in b and b"<!DOCTYPE" not in b and b"<!ENTITY" not in b,"xml-danger")
    b.decode("utf-8","strict")
    if b.startswith(b"<?xml"):
        q=b.find(b"?>",0,256);need(q>=0,"xml-declaration")
        h=b[:q];m=re.search(rb"encoding\s*=\s*(['\"])([^'\"]+)\1",h,re.I)
        if m:need(m.group(2).lower()==b"utf-8","xml-encoding")
    return b
def one(e,tag):
    rows=e.findall(tag);need(len(rows)==1,"xml-cardinality");return rows[0]
def scalar(e):
    need(len(e)==0 and type(e.text) is str and e.text==e.text.strip() and 0<len(e.text)<=65536,"xml-scalar")
    return e.text
def small_tree(raw,tag):
    root=ET.fromstring(xml_bytes(raw));need(root.tag==tag,"xml-root")
    stack=[(root,1)];nodes=0
    while stack:
        e,d=stack.pop();nodes+=1
        need(nodes<=65536 and d<=32 and len(e.attrib)<=32 and '{http://www.w3.org/XML/1998/namespace}base' not in e.attrib and e.tag!="{http://www.w3.org/2001/XInclude}include","xml-bound")
        stack.extend((x,d+1) for x in e)
    return root
def parse_metalink(raw):
    root=small_tree(raw,ML+"metalink")
    need(root.attrib.get("version")=="3.0","metalink-version")
    fs=one(root,ML+"files");f=one(fs,ML+"file")
    need(len(fs)==1 and f.attrib=={"name":"repomd.xml"},"metalink-file")
    n=dec(scalar(one(f,ML+"size")),MAX_SMALL)
    verification=one(f,ML+"verification");dig={}
    for e in verification:
        need(e.tag==ML+"hash" and set(e.attrib)=={"type"},"metalink-hash")
        k=e.attrib["type"];need(k in ("md5","sha1","sha256","sha512") and k not in dig,"metalink-hash")
        dig[k]=hexval(scalar(e),{"md5":32,"sha1":40,"sha256":64,"sha512":128}[k])
    need("sha256" in dig,"metalink-sha256")
    urls=one(f,ML+"resources");need(0<len(urls)<=4096,"mirror-roster")
    allowed={}
    for e in urls:
        need(e.tag==ML+"url","mirror-tag")
        u=scalar(e)
        for host in MIRRORS:
            if u=="https://"+host+REPO_MD:
                need(host not in allowed and e.attrib.get("protocol")=="https" and e.attrib.get("type")=="https","mirror-duplicate")
                allowed[host]=True
    selected=next((h for h in MIRRORS if h in allowed),None);need(selected is not None,"mirror-not-listed")
    return selected,n,dig
def parse_repomd(raw):
    root=small_tree(raw,RM+"repomd")
    rows=[x for x in root.findall(RM+"data") if x.attrib.get("type")=="primary"]
    need(len(rows)==1 and rows[0].attrib=={"type":"primary"},"primary-cardinality")
    p=rows[0];cs=one(p,RM+"checksum");oc=one(p,RM+"open-checksum")
    need(cs.attrib=={"type":"sha256"} and oc.attrib=={"type":"sha256"},"primary-digest-type")
    digest=hexval(scalar(cs),64);opened=hexval(scalar(oc),64)
    n=dec(scalar(one(p,RM+"size")),MAX_COMPRESSED);on=dec(scalar(one(p,RM+"open-size")),MAX_OPEN)
    loc=one(p,RM+"location");need(set(loc.attrib)=={"href"} and len(loc)==0,"primary-location")
    href=loc.attrib["href"]
    need(re.fullmatch(r"repodata/"+digest+r"-primary\.xml\.(gz|zst)",href) is not None,"primary-path")
    need(href.endswith(".zst"),"primary-codec-unadmitted")
    return href,n,digest,on,opened
# Fixed stock Python3.14 extension admission. No package manager execution.
# Current protected runner installed-member parity only, not vendor provenance.
PROVIDER_APPROVED=True
ZMOD="/usr/lib/python3.14/lib-dynload/_zstd.cpython-314-x86_64-linux-gnu.so"
ZALIAS="/usr/lib/x86_64-linux-gnu/libzstd.so.1"
PYEXE="/usr/bin/python3.14"
CACHE="/etc/ld.so.cache"
LIBC="/usr/lib/x86_64-linux-gnu/libc.so.6"
provider=None
providerPending=False
providerOwners=[]
providerFacts={}
providerAliases={}
providerMaps=None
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
def exact_alias(path):
    s=protected(path,True);raw=os.readlink(path)
    need(re.fullmatch(r"libzstd\.so\.1\.[0-9]{1,3}\.[0-9]{1,3}",raw) is not None,"provider-alias-target")
    target=os.path.dirname(path)+"/"+raw
    protected(target)
    providerAliases[path]=(pfacts(s),raw,target)
    return target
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
def elf_dependencies(raw,allowed,soname=None):
    need(len(raw)>=64 and raw[:7]==b"\x7fELF\x02\x01\x01","provider-elf")
    e=struct.unpack_from("<16sHHIQQQIHHHHHH",raw,0)
    need(e[1]==3 and e[2]==62 and e[3]==1 and e[8]==64 and e[9]==56 and 0<e[10]<=128 and e[5]+56*e[10]<=len(raw),"provider-elf-header")
    rows=[struct.unpack_from("<IIQQQQQQ",raw,e[5]+56*i) for i in range(e[10])]
    loads=[r for r in rows if r[0]==1]
    dyn=[r for r in rows if r[0]==2]
    need(loads and len(dyn)==1 and not any(r[0]==3 for r in rows),"provider-elf-roster")
    for r in loads:
        need(r[5]<=r[6] and r[2]+r[5]<=len(raw) and r[3]+r[6]<1<<64 and not (r[1]&3==3),"provider-elf-load")
    def mapped(a,n):
        hits=[r for r in loads if a<r[3]+r[6] and r[3]<a+n]
        need(len(hits)==1 and hits[0][3]<=a and a+n<=hits[0][3]+hits[0][5],"provider-elf-map")
        return hits[0][2]+a-hits[0][3]
    d=dyn[0];n=d[5]
    need(0<n<=65536 and n%16==0 and d[2]==mapped(d[3],n),"provider-elf-dynamic")
    tags={}
    for off in range(d[2],d[2]+n,16):
        t,v=struct.unpack_from("<qQ",raw,off)
        if t==0:break
        need(t not in (15,29,0x6ffffefb,0x6ffffefc,0x7ffffffd,0x7fffffff),"provider-elf-search")
        tags.setdefault(t,[]).append(v)
    else:raise Refused("provider-elf-terminator")
    need(len(tags.get(5,[]))==len(tags.get(10,[]))==1,"provider-elf-strtab")
    a=tags[5][0];n=tags[10][0]
    need(0<n<=1048576,"provider-elf-strtab")
    off=mapped(a,n);strings=raw[off:off+n];deps=[]
    for v in tags.get(1,[]):
        need(v<n,"provider-elf-name")
        end=strings.find(b"\0",v,min(n,v+128));need(end>v,"provider-elf-name")
        deps.append(strings[v:end].decode("ascii","strict"))
    need(len(deps)==len(set(deps)) and set(deps)==set(allowed),"provider-elf-dependencies")
    if soname is not None:
        need(len(tags.get(14,[]))==1 and tags[14][0]<n,"provider-elf-soname")
        v=tags[14][0];end=strings.find(b"\0",v,min(n,v+128))
        need(end>v and strings[v:end]==soname.encode("ascii"),"provider-elf-soname")
def own_maps():
    # Own-process kernel metadata only. No addresses, path names or rows emitted.
    path="/proc/self/maps"
    o={"fd":None,"attempt":False,"path":path};providerOwners.append(o)
    o["attempt"]=True
    try:fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    except OSError:
        o["attempt"]=False;raise
    o["fd"]=fd
    try:
        need(stat.S_ISREG(os.fstat(fd).st_mode),"provider-map-kind")
        data=bytearray()
        while True:
            remaining();b=os.read(fd,min(65536,1048577-len(data)))
            if not b:break
            data.extend(b);need(len(data)<=1048576,"provider-maps-cap")
    finally:
        os.close(fd);o["fd"]=None;o["attempt"]=False
    out={}
    for row in data.decode("ascii","strict").splitlines():
        m=re.fullmatch(r"[0-9a-f]+-[0-9a-f]+ +([r-][w-][x-][ps]) +[0-9a-f]+ +([0-9a-f]+):([0-9a-f]+) +([0-9]+)(?: +(.*))?",row)
        need(m is not None,"provider-map-row")
        perms,maj,minor,ino,name=m.groups()
        need(not ("w" in perms and "x" in perms),"provider-map-wx")
        if not name or name.startswith("["):
            if "x" in perms:need(name in ("[vdso]","[vsyscall]"),"provider-map-anon-exec")
            continue
        need(name.startswith("/") and not name.endswith(" (deleted)") and int(ino)>0,"provider-map-path")
        item=(os.makedev(int(maj,16),int(minor,16)),int(ino))
        need(name not in out or out[name]==item,"provider-map-identity")
        out[name]=item
    need(len(out)<=256,"provider-map-roster")
    return out
def provider_recheck():
    for p,(facts,_) in tuple(providerFacts.items()):
        stock_read(p,facts[6])
    for p,(facts,raw,target) in providerAliases.items():
        need(pfacts(protected(p,True))==facts and os.readlink(p)==raw and os.path.dirname(p)+"/"+raw==target,"provider-alias-recheck")
    try:os.lstat("/etc/ld.so.preload")
    except FileNotFoundError:pass
    else:raise Refused("provider-preload")
    need(own_maps()==providerMaps,"provider-map-recheck")
def admit_zstd():
    global provider,providerPending,providerMaps,phase
    phase="zstd-provider"
    need(PROVIDER_APPROVED and sys.version_info[:3]==(3,14,4) and sys.executable==PYEXE and os.readlink("/proc/self/exe")==PYEXE,"provider-python")
    need(sys.path==["/usr/lib/python314.zip","/usr/lib/python3.14","/usr/lib/python3.14/lib-dynload"] and "_zstd" not in sys.modules,"provider-python-path")
    need(not any(k.startswith("LD_") or k in ("GLIBC_TUNABLES","PYTHONSTARTUP","PYTHONUSERBASE") for k in os.environ),"provider-environment")
    try:os.lstat("/usr/lib/python314.zip")
    except FileNotFoundError:pass
    else:raise Refused("provider-zip")
    try:os.lstat("/etc/ld.so.preload")
    except FileNotFoundError:pass
    else:raise Refused("provider-preload")
    member(PYEXE,("python3.14-minimal","python3.14-minimal:amd64"),16*1048576)
    stock_read(CACHE,2*1048576)
    member(LIBC,("libc6:amd64",),8*1048576)
    lib=exact_alias(ZALIAS)
    elf_dependencies(member(lib,("libzstd1:amd64",),4*1048576),("libc.so.6",),"libzstd.so.1")
    elf_dependencies(member(ZMOD,("libpython3.14-stdlib:amd64","libpython3.14-stdlib"),2*1048576),("libzstd.so.1","libc.so.6"))
    spec=importlib.machinery.PathFinder.find_spec("_zstd",sys.path)
    need(spec is not None and spec.origin==ZMOD and type(spec.loader) is importlib.machinery.ExtensionFileLoader,"provider-spec")
    before=own_maps()
    need(before.get(PYEXE)==providerFacts[PYEXE][0][:2] and before.get(LIBC)==providerFacts[LIBC][0][:2] and ZMOD not in before and before.get(lib)==providerFacts[lib][0][:2] and [q for q in before if os.path.basename(q).startswith("libzstd.so")]==[lib],"provider-baseline")
    # Refuse before import if the exact SONAME provider is not already mapped.
    providerPending=True
    import _zstd
    peek=own_maps()
    need(_zstd.__file__==ZMOD and peek==dict(before,**{ZMOD:providerFacts[ZMOD][0][:2]}),"provider-loaded-roster")
    providerMaps=peek
    provider=_zstd
    need(type(provider.ZSTD_d_windowLogMax) is int,"provider-option")
    provider_recheck()
    phase="zstd-kat"
    fixture=bytes.fromhex("28b52ffd2003190000616263")
    expected=hashlib.sha256(b"abc").hexdigest()
    need(decompress(fixture,3,expected)==b"abc","provider-kat")
    for bad in (fixture+fixture,fixture[:-1],fixture+b"x"):
        try:decompress(bad,3,expected)
        except Refused:pass
        else:raise Refused("provider-kat-negative")
    provider_recheck()
    providerPending=False
def decompress(raw,n,digest):
    need(provider is not None and 0<n<=MAX_OPEN and 0<len(raw)<=MAX_COMPRESSED and raw[:4]==b"\x28\xb5\x2f\xfd","primary-zstd-frame")
    dec=provider.ZstdDecompressor(options={provider.ZSTD_d_windowLogMax:26})
    body=bytearray();pos=0;calls=0
    while not dec.eof:
        remaining();calls+=1;need(calls<=4096,"primary-zstd-progress")
        if dec.needs_input:
            need(pos<len(raw),"primary-zstd-truncated")
            chunk=raw[pos:pos+65536];pos+=len(chunk)
        else:chunk=b""
        b=dec.decompress(chunk,min(65536,n+1-len(body)))
        need(type(b) is bytes,"primary-zstd-output")
        body.extend(b);need(len(body)<=n,"primary-open-cap")
        need(bool(chunk) or bool(b) or dec.eof or dec.needs_input,"primary-zstd-progress")
    need(not dec.unused_data and pos==len(raw),"primary-zstd-trailing")
    need(len(body)==n and hashlib.sha256(body).hexdigest()==digest,"primary-open-digest")
    remaining()
    return bytes(body)
GZIPMOD="/usr/lib/python3.14/lib-dynload/zlib.cpython-314-x86_64-linux-gnu.so"
GZIPALIAS="/usr/lib/x86_64-linux-gnu/libz.so.1"
GZIPLIB="/usr/lib/x86_64-linux-gnu/libz.so.1.3.1"
gzipProvider=None
def elf_python_zlib(raw):
    need(len(raw)>=64 and raw[:7]==b"\x7fELF\x02\x01\x01","provider-elf")
    e=struct.unpack_from("<16sHHIQQQIHHHHHH",raw,0)
    need(e[1] in (2,3) and e[2]==62 and e[3]==1 and e[8]==64 and e[9]==56 and 0<e[10]<=128 and e[5]+56*e[10]<=len(raw),"provider-elf-header")
    rows=[struct.unpack_from("<IIQQQQQQ",raw,e[5]+56*i) for i in range(e[10])]
    loads=[r for r in rows if r[0]==1]
    dyn=[r for r in rows if r[0]==2]
    interps=[r for r in rows if r[0]==3]
    need(loads and len(dyn)==1 and len(interps)==1,"gzip-python-elf-roster")
    interp=interps[0];literal=b"/lib64/ld-linux-x86-64.so.2\0"
    need(interp[5]==len(literal) and interp[2]+interp[5]<=len(raw) and raw[interp[2]:interp[2]+interp[5]]==literal,"gzip-python-interpreter")
    for r in loads:
        need(r[5]<=r[6] and r[2]+r[5]<=len(raw) and r[3]+r[6]<1<<64 and not (r[1]&3==3),"provider-elf-load")
    def mapped(a,n):
        hits=[r for r in loads if a<r[3]+r[6] and r[3]<a+n]
        need(len(hits)==1 and hits[0][3]<=a and a+n<=hits[0][3]+hits[0][5],"provider-elf-map")
        return hits[0][2]+a-hits[0][3]
    d=dyn[0];n=d[5]
    need(0<n<=65536 and n%16==0 and d[2]==mapped(d[3],n),"provider-elf-dynamic")
    tags={}
    for off in range(d[2],d[2]+n,16):
        t,v=struct.unpack_from("<qQ",raw,off)
        if t==0:break
        need(t not in (15,29,0x6ffffefb,0x6ffffefc,0x7ffffffd,0x7fffffff),"provider-elf-search")
        tags.setdefault(t,[]).append(v)
    else:raise Refused("provider-elf-terminator")
    need(len(tags.get(5,[]))==len(tags.get(10,[]))==1,"provider-elf-strtab")
    a=tags[5][0];n=tags[10][0]
    need(0<n<=1048576,"provider-elf-strtab")
    off=mapped(a,n);strings=raw[off:off+n];deps=[]
    for v in tags.get(1,[]):
        need(v<n,"provider-elf-name")
        end=strings.find(b"\0",v,min(n,v+128));need(end>v,"provider-elf-name")
        deps.append(strings[v:end].decode("ascii","strict"))
    # Selected direct provider relation, not a new complete interpreter closure.
    need(len(deps)==len(set(deps)) and "libz.so.1" in deps,"gzip-python-direct-needed")

def gzip_extension_member():
    raw=stock_read(GZIPMOD,2*1048576);rel=GZIPMOD[1:];hits=[]
    for pkg in ("libpython3.14-minimal","libpython3.14-minimal:amd64","libpython3.14-stdlib","libpython3.14-stdlib:amd64"):
        base="/var/lib/dpkg/info/"+pkg
        try:os.lstat(base+".md5sums")
        except FileNotFoundError:continue
        ms=stock_read(base+".md5sums",2*1048576).decode("ascii","strict").splitlines()
        roster=stock_read(base+".list",2*1048576).decode("utf-8","strict").splitlines()
        rows=[r for r in ms if r.endswith("  "+rel)];count=roster.count(GZIPMOD)
        need(len(rows)==count and count<=1,"gzip-extension-package-roster")
        if count:
            need(re.fullmatch(r"[0-9a-f]{32}  "+re.escape(rel),rows[0]) is not None and hashlib.md5(raw,usedforsecurity=False).hexdigest()==rows[0][:32],"gzip-extension-package-md5")
            hits.append(pkg)
    need(len(hits)==1,"gzip-extension-package-owner")
    return raw

def gzip_decompress(raw,n,digest):
    need(gzipProvider is not None and 0<n<=MAX_OPEN and 18<=len(raw)<=MAX_COMPRESSED and raw[:3]==b"\x1f\x8b\x08" and not raw[3]&0xe0,"gzip-frame")
    dec=gzipProvider.decompressobj(wbits=31)
    body=bytearray();pos=0;calls=0;tail=b""
    while not dec.eof:
        remaining();calls+=1;need(calls<=4096,"gzip-progress")
        if tail:chunk=tail
        elif pos<len(raw):chunk=raw[pos:pos+65536];pos+=len(chunk)
        else:chunk=b""
        cap=min(65536,n+1-len(body));need(cap>0,"gzip-open-cap")
        try:b=dec.decompress(chunk,cap)
        except gzipProvider.error:raise Refused("gzip-invalid")
        tail=dec.unconsumed_tail
        need(type(b) is bytes and len(b)<=cap and type(tail) is bytes and len(tail)<=len(chunk) and (not tail or chunk.endswith(tail)),"gzip-output")
        body.extend(b);need(len(body)<=n,"gzip-open-cap")
        need(bool(b) or len(tail)<len(chunk) or dec.eof,"gzip-progress")
        need(not dec.unused_data,"gzip-trailing")
    need(not tail and not dec.unconsumed_tail and not dec.unused_data and pos==len(raw),"gzip-trailing")
    need(len(body)==n and hashlib.sha256(body).hexdigest()==digest,"gzip-open-digest")
    remaining()
    return bytes(body)

def admit_gzip():
    global gzipProvider,providerPending,providerMaps,phase
    phase="gzip-provider"
    provider_recheck()
    need(PROVIDER_APPROVED and sys.meta_path==[importlib.machinery.BuiltinImporter,importlib.machinery.FrozenImporter,importlib.machinery.PathFinder],"gzip-finders")
    alias=protected(GZIPALIAS,True);literal=os.readlink(GZIPALIAS)
    need(literal=="libz.so.1.3.1" and os.path.dirname(GZIPALIAS)+"/"+literal==GZIPLIB,"gzip-alias")
    providerAliases[GZIPALIAS]=(pfacts(alias),literal,GZIPLIB)
    elf_dependencies(member(GZIPLIB,("zlib1g:amd64",),4*1048576),("libc.so.6",),"libz.so.1")
    before=own_maps()
    need(before==providerMaps,"gzip-baseline")
    libMapped=before.get(GZIPLIB)==providerFacts[GZIPLIB][0][:2] and [q for q in before if re.fullmatch(r"libz\.so(?:\..*)?",os.path.basename(q))]==[GZIPLIB]
    builtin="zlib" in sys.builtin_module_names
    need(stat.S_ISDIR(protected(os.path.dirname(GZIPMOD)).st_mode),"gzip-module-parent")
    try:os.lstat(GZIPMOD);shared=True
    except FileNotFoundError:shared=False
    print("HUB_FEDORA45_GZIP_PROVIDER_BASELINE builtinRegistered="+str(builtin).lower()+" fixedExtensionPresent="+str(shared).lower()+" exactLibMapped="+str(libMapped).lower()+" requests=0",flush=True)
    need(libMapped and builtin!=shared,"gzip-form")
    if builtin:
        spec=importlib.machinery.BuiltinImporter.find_spec("zlib")
        need(spec is not None and spec.origin=="built-in" and spec.loader is importlib.machinery.BuiltinImporter and GZIPMOD not in before,"gzip-builtin-spec")
        elf_python_zlib(member(PYEXE,("python3.14-minimal","python3.14-minimal:amd64"),16*1048576))
        expected=before
        form="builtin"
    else:
        need(importlib.machinery.BuiltinImporter.find_spec("zlib") is None,"gzip-shared-form")
        spec=importlib.machinery.PathFinder.find_spec("zlib",sys.path)
        need(spec is not None and spec.origin==GZIPMOD and type(spec.loader) is importlib.machinery.ExtensionFileLoader,"gzip-shared-spec")
        elf_dependencies(gzip_extension_member(),("libz.so.1","libc.so.6"))
        identity=providerFacts[GZIPMOD][0][:2]
        need((GZIPMOD in before)==("zlib" in sys.modules) and (GZIPMOD not in before or before[GZIPMOD]==identity),"gzip-shared-baseline")
        expected=dict(before,**{GZIPMOD:identity})
        form="shared"
    provider_recheck()
    providerPending=True
    if "zlib" in sys.modules:z=sys.modules["zlib"]
    else:
        import zlib as z
    need(type(z) is type(sys) and sys.modules.get("zlib") is z and z.__spec__.name=="zlib","gzip-module")
    if builtin:need(z.__spec__.origin=="built-in" and z.__loader__ is importlib.machinery.BuiltinImporter and not hasattr(z,"__file__"),"gzip-builtin-loaded")
    else:need(z.__file__==GZIPMOD and z.__spec__.origin==GZIPMOD and type(z.__loader__) is importlib.machinery.ExtensionFileLoader,"gzip-shared-loaded")
    need(own_maps()==expected,"gzip-loaded-roster")
    providerMaps=expected;gzipProvider=z
    need(z.MAX_WBITS==15 and z.ZLIB_RUNTIME_VERSION=="1.3.1","gzip-runtime-version")
    provider_recheck()
    phase="gzip-kat"
    # RFC1952 gzip member, RFC1951 final stored block: abc, CRC32 352441c2, ISIZE 3.
    fixture=bytes.fromhex("1f8b08000000000000ff010300fcff616263c241243503000000")
    digest=hashlib.sha256(b"abc").hexdigest()
    need(gzip_decompress(fixture,3,digest)==b"abc","gzip-kat")
    badcases=((fixture+fixture,3),(fixture+b"x",3),(fixture[:-1],3),(fixture[:-8]+bytes([fixture[-8]^1])+fixture[-7:],3),(fixture,2))
    for bad,n in badcases:
        try:gzip_decompress(bad,n,digest)
        except Refused as e:need(e.code in ("gzip-trailing","gzip-invalid","gzip-progress","gzip-open-cap","gzip-open-digest"),"gzip-kat-negative-reason")
        else:raise Refused("gzip-kat-negative")
    provider_recheck()
    providerPending=False
    print("HUB_FEDORA45_GZIP_PROVIDER_OK form="+form+" stockLocalPackageParity=true exactLibraryMapped=true moduleIdentity=true mapRosterExact=true positiveKat=true negativeKat=5 requests=0 releaseAcceptance=false",flush=True)

def parse_primary(raw):
    xml_bytes(raw)
    root=None;stack=[];count=nodes=0;matches=[]
    for event,e in ET.iterparse(io.BytesIO(raw),events=("start","end")):
        remaining()
        if event=="start":
            stack.append(e);nodes+=1
            need(nodes<=2000000 and len(stack)<=32 and len(e.attrib)<=32 and '{http://www.w3.org/XML/1998/namespace}base' not in e.attrib and e.tag!="{http://www.w3.org/2001/XInclude}include","primary-xml-bound")
            if len(stack)==1:
                root=e;need(e.tag==CM+"metadata" and set(e.attrib)=={"packages"},"primary-root")
                declared=dec(e.attrib["packages"],100000)
            elif len(stack)==2:need(e.tag==CM+"package" and e.attrib=={"type":"rpm"},"primary-package")
            continue
        need(stack and stack[-1] is e,"primary-stack")
        if len(stack)==2:
            count+=1;need(count<=declared,"primary-count")
            name=scalar(one(e,CM+"name"));arch=scalar(one(e,CM+"arch"));v=one(e,CM+"version")
            loc=one(e,CM+"location");need("href" in loc.attrib,"package-location")
            # Any row with exact public target href must also be exact identity.
            hit=name==PACKAGE and arch=="src" and v.attrib.get("ver")==PACKAGE_VERSION and v.attrib.get("rel")==PACKAGE_RELEASE
            target=loc.attrib["href"]==PACKAGE_HREF
            if hit or target:
                need(hit and target and v.attrib=={"epoch":"0","ver":PACKAGE_VERSION,"rel":PACKAGE_RELEASE} and loc.attrib=={"href":PACKAGE_HREF} and len(loc)==0,"package-identity")
                cs=one(e,CM+"checksum");need(cs.attrib=={"type":"sha256","pkgid":"YES"},"package-digest-type")
                digest=hexval(scalar(cs),64)
                size=one(e,CM+"size");need(set(size.attrib)=={"package","installed","archive"},"package-size")
                n=dec(size.attrib["package"],MAX_COMPRESSED)
                matches.append((n,digest));need(len(matches)==1,"package-duplicate")
            root.remove(e);e.clear()
        stack.pop()
    need(root is not None and not stack and count==declared and len(matches)==1,"package-coverage")
    return matches[0]
def header(raw,at,region):
    remaining();need(at>=96 and at+16<=len(raw) and raw[at:at+8]==bytes.fromhex('8eade80100000000'),'header-magic')
    n,d=struct.unpack_from('>II',raw,at+8)
    need(1<=n<=4096 and 16<=d<=1048576 and at+16+16*n+d<=len(raw),'header-bound')
    base=at+16+16*n;end=base+d
    entries=[struct.unpack_from('>IIiI',raw,at+16+i*16) for i in range(n)]
    first=entries[0];tag,typ,trailer,count=first
    need(tag==region and typ==7 and count==16 and 0<=trailer<=d-16,'region-entry')
    need(struct.unpack_from('>IIiI',raw,base+trailer)==(region,7,-16*n,16),'region-trailer')
    # Strict subset: one full immutable region, optional zero-only final padding <=7 bytes.
    need(d-trailer-16<=7 and not any(raw[base+trailer+16:end]),'region-tail')
    tags=[e[0] for e in entries];need(tags==sorted(tags) and len(tags)==len(set(tags)),'header-tags')
    values={};spans=[]
    for t,k,o,c in entries[1:]:
        remaining();need(1<=k<=9 and 0<=o<trailer and 1<=c<=1048576,'entry-shape')
        if k in (1,2,3,4,5,7):
            width={1:1,2:1,3:2,4:4,5:8,7:1}[k]
            need(o%width==0 and c<=(trailer-o)//width,'entry-bounds')
            stop=o+c*width
        else:
            need(k!=6 or c==1,'entry-string-count')
            need(c<=30000,'entry-string-count')
            stop=o
            for i in range(c):
                if i%64==0:remaining()
                z=raw.find(b'\0',base+stop,base+trailer)
                need(z>=0,'entry-string-end');stop=z-base+1
        spans.append((o,stop));values[t]=(k,c,raw[base+o:base+stop])
    prev=0
    for lo,hi in sorted(spans):
        need(lo>=prev and not any(raw[base+prev:base+lo]),'entry-overlap-or-padding')
        prev=hi
    need(prev<=trailer and not any(raw[base+prev:base+trailer]),'entry-padding')
    return values,end

def strings(t,k,scalar=False):
    need(k in t,'tag-missing')
    typ,c,raw=t[k];need(typ==(6 if scalar else 8) and raw.endswith(b'\0'),'tag-type')
    a=raw[:-1].split(b'\0');need(len(a)==c and all(len(x)<=65536 for x in a),'tag-string-count')
    out=[x.decode('utf-8','strict') for x in a]
    if scalar:need(c==1,'tag-scalar');return out[0]
    return out
def ints(t,k,typ,scalar=False):
    need(k in t,'tag-missing');actual,c,raw=t[k];need(actual==typ and typ in (3,4,5),'tag-type')
    width={3:2,4:4,5:8}[typ];need(len(raw)==c*width and c<=30000,'tag-int-count')
    a=[int.from_bytes(raw[i:i+width],'big') for i in range(0,len(raw),width)]
    if scalar:need(c==1,'tag-scalar');return a[0]
    return a

def hash_tag(t,k,scalar=False):
    v=strings(t,k,scalar)
    if not scalar:need(len(v)==1,"digest-count");v=v[0]
    return hexval(v,64)
def size_tag(t,a,b):
    need((a in t)!=(b in t),"size-tag")
    return ints(t,a,4,True) if a in t else ints(t,b,5,True)
def srpm_header(raw):
    need(len(raw)==SRPM_BYTES and hashlib.sha256(raw).hexdigest()==SRPM_SHA,"srpm-pin")
    need(raw[:6]==bytes.fromhex("edabeedb0300") and raw[6:8]==b"\x00\x01","srpm-lead-v4")
    sig,at=header(raw,96,62);pad=(-at)%8
    need(at+pad<=len(raw) and not any(raw[at:at+pad]),"signature-pad")
    start=at+pad;tags,end=header(raw,start,63)
    need(end<len(raw) and 5114 not in tags and 1044 not in tags,"srpm-format")
    # RPM 6.1 finalizeSourceHeader writes explicit SOURCEPACKAGE=1; do not infer source from ARCH.
    need(1106 in tags and ints(tags,1106,4,True)==1,"source-tag")
    need(strings(tags,1000,True)==PACKAGE and strings(tags,1001,True)==PACKAGE_VERSION and strings(tags,1002,True)==PACKAGE_RELEASE and (1003 not in tags or ints(tags,1003,4,True)==0),"srpm-nevr")
    # RPM 6.1 copies the main binary header ARCH into the source header.
    # RPM 6.1 rpmrc.in arch_canon target names, plus src/noarch. Descriptive source metadata only.
    # Source identity is independently required above; no binary applicability or build inference.
    arch=strings(tags,1022,True)
    known_arch=(
        "aarch64","alpha","alphaev5","alphaev56","alphaev6","alphaev67","alphapca56","amd64",
        "armv3l","armv4b","armv4l","armv5tejl","armv5tel","armv5tl","armv6hl","armv6l",
        "armv7hl","armv7hnl","armv7l","armv8hl","armv8l","athlon","e2k","e2k16c",
        "e2k1cp","e2k2c3","e2k8c","e2k8c2","e2kv4","e2kv5","e2kv6","em64t",
        "geode","i370","i386","i486","i586","i686","ia32e","ia64",
        "loongarch64","m68k","m68kmint","mips","mips64","mips64el","mips64r6","mips64r6el",
        "mipsel","mipsr6","mipsr6el","noarch","pentium3","pentium4","ppc","ppc32dy4",
        "ppc64","ppc64iseries","ppc64le","ppc64p7","ppc64pseries","ppc8260","ppc8560","ppciseries",
        "ppcpseries","riscv64","rs6000","s390","s390x","sgi","sh","sh3",
        "sh4","sh4a","sparc","sparc64","sparc64v","sparcv8","sparcv9","sparcv9v",
        "src","x86_64","x86_64_v2","x86_64_v3","x86_64_v4","xtensa",
    )
    arch_class=arch if arch in known_arch else "other"
    print("HUB_FEDORA45_SRPM_HEADER_ARCH_CLASS class="+arch_class+" sourceTagPositive=true sourceLead=true binarySourceTagAbsent=true exactNEVR=true accepted="+str(arch in known_arch).lower()+" releaseAcceptance=false",flush=True)
    need(arch in known_arch,"srpm-header-arch")
    # Fixed public RPM tag shape census only. No values, unknown tags, or decoded content.
    # These statuses are not admission: every existing predicate below remains mandatory.
    def tag_shape(table,key,typ,scalar=False):
        if key not in table:return "missing"
        actual,count,_=table[key]
        if actual!=typ:return "type"
        if (scalar and count!=1) or count<1:return "count"
        return "shape"
    observed=(
        ("payloadFormat",tags,1124,6,True),("payloadCompressor",tags,1125,6,True),
        ("headerSHA256",sig,273,6,True),("signatureSize32",sig,1000,4,True),
        ("signatureSize64",sig,270,5,True),("archiveSize32",sig,1007,4,True),
        ("archiveSize64",sig,271,5,True),("mainArchiveSize",tags,1046,4,True),
        ("payloadSHA256",tags,5092,8,True),("payloadSHA256Alt",tags,5097,8,True),
        ("signatureDSA",sig,267,7,False),("signatureRSA",sig,268,7,False),
        ("baseNames",tags,1117,8,False),("dirNames",tags,1118,8,False),
        ("dirIndexes",tags,1116,4,False),("fileSizes32",tags,1028,4,False),
        ("fileModes",tags,1030,3,False),("fileFlags",tags,1037,4,False),
        ("fileDigests",tags,1035,8,False),("fileLinkTos",tags,1036,8,False),
        ("fileDevices",tags,1095,4,False),("fileInodes",tags,1096,4,False),
        ("fileDigestAlgo",tags,5011,4,True),("oldFileNames",tags,1027,8,False),
        ("longFileSizes",tags,5008,5,False),("mainPayloadSize",tags,5112,5,True),
        ("mainPayloadSizeAlt",tags,5113,5,True))
    print("HUB_FEDORA45_SRPM_FIXED_TAG_SHAPES "+" ".join(name+"="+tag_shape(table,key,typ,scalar) for name,table,key,typ,scalar in observed)+" headerAdmission=false rpmSignature=false releaseAcceptance=false",flush=True)
    need(strings(tags,1124,True)=="cpio","srpm-payload-format")
    codec=strings(tags,1125,True)
    codec_class=codec if codec in ("zstd","gzip","xz","bzip2","lzma") else "other"
    need(hash_tag(sig,273,True)==hashlib.sha256(raw[start:end]).hexdigest(),"srpm-header-digest")
    need(size_tag(sig,1000,270)==len(raw)-start,"srpm-signature-size")
    n=size_tag(sig,1007,271);need(0<n<=MAX_OPEN,"srpm-open-size")
    if 1046 in tags:need(ints(tags,1046,4,True)==n,"srpm-open-size-parity")
    payload=raw[end:];need(hash_tag(tags,5092)==hashlib.sha256(payload).hexdigest(),"srpm-compressed-digest")
    opened=hash_tag(tags,5097)
    # Presence and bounds only. Never interpret signature packets as verified.
    sigids=[k for k in (267,268) if k in sig]
    need(len(sigids)==1 and sig[sigids[0]][0]==7 and 1<=sig[sigids[0]][1]<=8192,"srpm-signature-envelope")
    names=strings(tags,1117);dirs=strings(tags,1118);idx=ints(tags,1116,4)
    sizes=ints(tags,1028,4);modes=ints(tags,1030,3);flags=ints(tags,1037,4)
    digests=strings(tags,1035);links=strings(tags,1036)
    devices=ints(tags,1095,4);inodes=ints(tags,1096,4)
    count=len(names)
    need(1<=count<=256 and dirs==[""] and idx==[0]*count and len(set(names))==count,"srpm-roster")
    need(all(len(x)==count for x in (sizes,modes,flags,digests,links,devices,inodes)) and ints(tags,5011,4,True)==8,"srpm-roster-parity")
    need(len(set(zip(devices,inodes)))==count and sum(sizes)<=n,"srpm-roster-links")
    rows={}
    for name,size,mode,fl,digest,link in zip(names,sizes,modes,flags,digests,links):
        remaining()
        need(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+~-]{0,199}",name) is not None and stat.S_ISREG(mode) and not mode&0o7000 and not link and 0<=size<=n,"srpm-file-kind")
        need(fl==(32 if name==SPEC else 0),"srpm-file-flags")
        rows[name]=(size,mode,hexval(digest,64))
    need(SPEC in rows and 0<rows[SPEC][0]<=262144,"srpm-spec-role")
    print("HUB_FEDORA45_SRPM_PINNED_HEADER_OK srpmBytes="+str(SRPM_BYTES)+" srpmSHA256="+SRPM_SHA+" headerArch="+arch+" payloadCodec="+codec_class+" openBytes="+str(n)+" files="+str(count)+" headerDigest=true compressedDigest=true signatureEnvelopePresent=true rpmSignature=false recipeObserved=false releaseAcceptance=false",flush=True)
    need(codec=="gzip" and n==5135268 and count==10,"srpm-codec-unadmitted")
    return payload,n,opened,rows
PATCH_NAMES=("06_use-intel-only-on-pre-gen4.diff","0001-xfree86-use-modesetting-driver-by-default-on-GeForce.patch","0001-xf86-dri2-Use-va_gl-as-vdpau_driver-for-Intel-i965-G.patch","0001-Fedora-hack-Make-the-suid-root-wrapper-always-start-.patch")
SPEC_PIN="21b7f1f188c674981971c789b800dadfb685c7183343ee63917500c47ecc5b3f"
def patch_path(token):
    need(re.fullmatch(r"[A-Za-z0-9._+-]+(?:/[A-Za-z0-9._+-]+){1,20}",token) is not None and len(token)<=240,"patch-path")
    parts=token.split("/")
    need(all(x not in (".","..") for x in parts),"patch-path")
    return "/".join(parts[1:]) # literal autosetup -p1, never resolve or apply
def patch_header(line,lead):
    need(line.startswith(lead),"patch-pair")
    fields=line[len(lead):].split("\t")
    need(len(fields) in (1,2) and (len(fields)==1 or re.fullmatch(r"[ -~]{1,96}",fields[1]) is not None),"patch-header")
    return patch_path(fields[0])
def patch_targets(raw):
    need(0<len(raw)<=262144 and b"\0" not in raw and b"\r" not in raw and raw.endswith(b"\n"),"patch-bytes")
    lines=raw.decode("utf-8","strict").split("\n")[:-1]
    need(1<=len(lines)<=8192 and all(len(l.encode("utf-8"))<=4096 for l in lines),"patch-lines")
    i=0;targets=[];hunks=0
    # Bounded unparsed preamble; recognized unified targets only, not global coverage.
    while i<len(lines) and not lines[i].startswith(("diff ","--- ")):
        remaining();l=lines[i]
        need(i<256 and not l.startswith(("+++ ","@@","Index:","GIT binary patch","Binary files ","rename ","copy ","new file mode ","deleted file mode ")), "patch-preamble")
        i+=1
    while i<len(lines):
        remaining()
        if lines[i]=="-- ":
            rest=lines[i+1:]
            need(len(rest) in (1,2) and re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}(?:[.A-Za-z0-9+-]*)",rest[0]) is not None and (len(rest)==1 or rest[1]==""),"patch-mail-tail")
            i=len(lines);break
        expected=None
        if lines[i].startswith("diff "):
            m=re.fullmatch(r"diff (--git|-[uNpPr]+) ([^ ]+) ([^ ]+)",lines[i])
            need(m is not None,"patch-diff-header")
            a,b=patch_path(m.group(2)),patch_path(m.group(3))
            need(a==b,"patch-rename");expected=a;i+=1
            if i<len(lines) and lines[i].startswith("index "):
                need(re.fullmatch(r"index [0-9a-f]{4,64}\.\.[0-9a-f]{4,64}(?: 100(?:644|755))?",lines[i]) is not None,"patch-index")
                i+=1
        need(i+2<len(lines),"patch-pair")
        a=patch_header(lines[i],"--- ");b=patch_header(lines[i+1],"+++ ")
        need(a==b and (expected is None or expected==a) and a not in targets,"patch-target-parity")
        targets.append(a);need(len(targets)<=32,"patch-target-cap");i+=2;local=0
        while i<len(lines) and lines[i].startswith("@@ "):
            remaining();m=re.fullmatch(r"@@ -([0-9]{1,9})(?:,([0-9]{1,9}))? \+([0-9]{1,9})(?:,([0-9]{1,9}))? @@(?: .*)?",lines[i])
            need(m is not None,"patch-hunk-header")
            left=int(m.group(2) or "1");right=int(m.group(4) or "1")
            need(0<left+right<=16384,"patch-hunk-size");i+=1;local+=1;hunks+=1
            need(hunks<=256,"patch-hunk-cap")
            while left or right:
                remaining();need(i<len(lines),"patch-hunk-short")
                l=lines[i];need(bool(l) and l[0] in " +-","patch-hunk-line")
                if l[0] in " -":left-=1
                if l[0] in " +":right-=1
                need(left>=0 and right>=0,"patch-hunk-count");i+=1
                if i<len(lines) and lines[i]=="\\ No newline at end of file":i+=1
        need(local>0,"patch-hunks")
        # Trailing mail separator or next exact diff/header only; no ignored patch metadata.
        if i<len(lines):need(lines[i]=="-- " or lines[i].startswith(("diff ","--- ")),"patch-between")
    need(i==len(lines) and bool(targets),"patch-coverage")
    return targets,hunks

def patch_census(spec,patches,rows):
    need(len(spec)==24139 and hashlib.sha256(spec).hexdigest()==SPEC_PIN and set(patches)==set(PATCH_NAMES),"patch-spec-pin")
    text=spec.decode("utf-8","strict");lines=text.split("\n")[:-1]
    need(len(lines)==653 and lines[226]=="%autosetup -p1 -n %{pkgname}-%{version}" and lines[249]=="%meson \\" and lines[296]=="    -D xkb_output_dir=\"%{_localstatedir}/lib/xkb\" \\","patch-recipe-pin")
    declarations=[]
    for l in lines:
        if re.match(r"^\s*Patch[0-9]*\s*:",l,re.ASCII|re.I):
            m=re.fullmatch(r"\s*Patch[0-9]*\s*:\s*([A-Za-z0-9][A-Za-z0-9._+~-]{0,199})\s*",l,re.ASCII|re.I)
            need(m is not None,"patch-declaration");declarations.append(m.group(1))
    need(tuple(declarations)==PATCH_NAMES,"patch-declarations")
    reports=[]
    for name in PATCH_NAMES:
        data=patches[name];need(len(data)==rows[name][0] and hashlib.sha256(data).hexdigest()==rows[name][2],"patch-member-pin")
        targets,hunks=patch_targets(data)
        affects=any(("xkb" in a.lower() or "xkm" in a.lower() or "meson" in a.lower() or "configure" in a.lower() or a.lower().endswith(("/makefile.am","/makefile.in","/config.h.in","/dix.h","/os.h","/xserver.man"))) for a in targets)
        reports.append({"name":name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest(),"targets":targets,"hunks":hunks,"xkbBuildPathCandidate":affects})
    out=json.dumps({"specPin":SPEC_PIN,"literalOutputOption":"%{_localstatedir}/lib/xkb","stripComponents":1,"patches":reports,"unifiedTargetsComplete":False,"preambleUnparsed":True,"globalTargetAbsenceInference":False,"patchesApplied":False,"macrosExpanded":False,"buildFlagsProved":False,"rpmSignature":False,"releaseAcceptance":False},ensure_ascii=True,separators=(",",":"))
    need(len(out)<=12000,"patch-receipt-cap")
    return out

def cpio_recipe(body,rows):
    # Strict flat ordinary source-archive subset. No path resolution, files or
    # nested archive parsing. Validate every data member before selecting spec.
    at=0;seen=set();spec=None;patches={}
    while True:
        remaining();need(at%4==0 and at+110<=len(body),"cpio-header")
        h=body[at:at+110];magic=h[:6]
        need(magic in (b"070701",b"070702") and re.fullmatch(rb"[0-9A-Fa-f]{104}",h[6:]) is not None,"cpio-format")
        ino,mode,uid,gid,nlink,mtime,size,devma,devmi,rdevma,rdevmi,namesize,check=(int(h[6+8*k:14+8*k],16) for k in range(13))
        at+=110;need(1<=namesize<=201 and at+namesize<=len(body),"cpio-name-size")
        name=body[at:at+namesize];need(name.endswith(b"\0") and name.count(b"\0")==1,"cpio-name")
        name=name[:-1].decode("ascii","strict");at+=namesize;pad=(-at)%4
        need(at+pad<=len(body) and not any(body[at:at+pad]),"cpio-name-padding");at+=pad
        if name=="TRAILER!!!":
            need(size==0 and check==0 and len(body)-at<=511 and not any(body[at:]) and seen==set(rows) and spec is not None,"cpio-trailer")
            need(set(patches)==set(PATCH_NAMES),"patch-roster")
            return spec,patches
        need(name in rows and name not in seen and stat.S_ISREG(mode) and nlink==1 and rdevma==rdevmi==0,"cpio-member")
        expected,expected_mode,digest=rows[name]
        need(size==expected and mode==expected_mode and at+size<=len(body),"cpio-member-parity")
        data=memoryview(body)[at:at+size]
        need(hashlib.sha256(data).hexdigest()==digest,"cpio-member-digest")
        if magic==b"070702":need(sum(data)&0xffffffff==check,"cpio-member-crc")
        else:need(check==0,"cpio-member-check")
        seen.add(name)
        if name==SPEC:spec=bytes(data)
        if name in PATCH_NAMES:
            need(0<size<=262144 and sum(len(x) for x in patches.values())+size<=1048576,"patch-copy-cap")
            patches[name]=bytes(data)
        at+=size;pad=(-at)%4;need(at+pad<=len(body) and not any(body[at:at+pad]),"cpio-data-padding");at+=pad
def recipe_evidence(spec,rows):
    text=spec.decode("utf-8","strict")
    need("\r" not in text and "\0" not in text and text.endswith("\n"),"spec-text")
    lines=text.split("\n")[:-1];need(1<=len(lines)<=8192,"spec-lines")
    need(all(len(l.encode("utf-8"))<=2048 for l in lines),"spec-line-cap")
    hits=[];patch_declarations=0;literal_patch_count=0;literal_patches=[]
    for i,l in enumerate(lines):
        remaining()
        low=l.lower()
        if re.match(r"^\s*Patch[0-9]*\s*:",l,re.ASCII|re.I):
            patch_declarations+=1
            m=re.fullmatch(r"\s*Patch[0-9]*\s*:\s*([A-Za-z0-9][A-Za-z0-9._+~-]{0,199})\s*",l,re.ASCII|re.I)
            if m is not None and m.group(1) in rows:
                literal_patch_count+=1;literal_patches.append(m.group(1))
        if any(x in low for x in ("xkb","xkm","xkbcomp","%meson","%configure","%autosetup","%autopatch","%patch","%build")) or re.match(r"^\s*Patch[0-9]*\s*:",l,re.ASCII|re.I):
            hits.append(i)
    need(len(hits)<=160 and len(set(literal_patches))==len(literal_patches),"spec-selection-cap")
    out=[]
    for i in hits:
        l=lines[i]
        need(all(c=="\t" or 32<=ord(c)<=126 for c in l),"spec-selection-ascii")
        out.append([i+1,l])
    receipt={"specName":SPEC,"specBytes":len(spec),"specSHA256":hashlib.sha256(spec).hexdigest(),"specLines":len(lines),"selected":out,"patchDeclarations":patch_declarations,"literalPatchCount":literal_patch_count,"literalPatchNames":literal_patches,"patchContentsInspected":False,"macrosExpanded":False,"buildFlagsProved":False,"rpmSignature":False,"releaseAcceptance":False}
    encoded=json.dumps(receipt,ensure_ascii=True,separators=(",",":"))
    need(0<len(out)<len(lines) and len(encoded)<=32000,"spec-output-cap")
    return encoded
def main():
    global phase,DEADLINE
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1,"owner")
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("GITHUB_ACTOR_ID")=="88369201" and os.environ.get("GITHUB_REF")==BRANCH and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","context")
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ),"environment")
    DEADLINE=time.monotonic()+180
    admit_zstd()
    admit_gzip()
    phase="tls-context"
    context=ssl.create_default_context()
    # CPython's OpenSSL-default build mode can leave minimum_version unset.
    # A process-local explicit floor only narrows permitted protocol versions.
    # No change to CA, options, verification flags, security level or ciphers.
    versions=ssl.TLSVersion
    classes={versions.MINIMUM_SUPPORTED:"unset",versions.SSLv3:"ssl3",
             versions.TLSv1:"tls1",versions.TLSv1_1:"tls1_1",
             versions.TLSv1_2:"tls1_2",versions.TLSv1_3:"tls1_3",
             versions.MAXIMUM_SUPPORTED:"maximum"}
    minimum=context.minimum_version;maximum=context.maximum_version
    controls=(context.protocol,context.check_hostname,context.verify_mode,
              context.options,context.verify_flags,context.security_level,maximum)
    client=controls[0]==ssl.PROTOCOL_TLS_CLIENT
    hostname=controls[1] is True
    verified=controls[2]==ssl.CERT_REQUIRED
    min_class=classes.get(minimum,"unknown");max_class=classes.get(maximum,"unknown")
    print("HUB_FEDORA45_TLS_CONTEXT_BEFORE client="+str(client).lower()+" hostname="+str(hostname).lower()+" certRequired="+str(verified).lower()+" minimum="+min_class+" maximum="+max_class+" requests=0",flush=True)
    need(client and hostname and verified,"tls-context-verification")
    lower=(versions.MINIMUM_SUPPORTED,versions.SSLv3,versions.TLSv1,versions.TLSv1_1)
    need(type(minimum) is versions and minimum in lower+(versions.TLSv1_2,versions.TLSv1_3),"tls-context-minimum")
    need(type(maximum) is versions and maximum in (versions.MAXIMUM_SUPPORTED,versions.TLSv1_2,versions.TLSv1_3),"tls-context-maximum")
    floor=versions.TLSv1_2 if minimum in lower else minimum
    need(maximum==versions.MAXIMUM_SUPPORTED or maximum>=floor,"tls-context-range")
    provider_recheck()
    if minimum in lower:context.minimum_version=floor
    post_min=context.minimum_version;post_max=context.maximum_version
    after=(context.protocol,context.check_hostname,context.verify_mode,
           context.options,context.verify_flags,context.security_level,post_max)
    same=tuple(x==y for x,y in zip(controls,after))
    floor_ok=type(post_min) is versions and post_min==floor and post_min>=versions.TLSv1_2
    print("HUB_FEDORA45_TLS_CONTEXT_AFTER minimum="+classes.get(post_min,"unknown")+" raised="+str(minimum in lower).lower()+" clientUnchanged="+str(same[0]).lower()+" hostnameUnchanged="+str(same[1]).lower()+" certModeUnchanged="+str(same[2]).lower()+" optionsUnchanged="+str(same[3]).lower()+" verifyFlagsUnchanged="+str(same[4]).lower()+" securityLevelUnchanged="+str(same[5]).lower()+" maximumUnchanged="+str(same[6]).lower()+" floorExact="+str(floor_ok).lower()+" requests=0",flush=True)
    need(all(same) and floor_ok and context.check_hostname is True and context.verify_mode==ssl.CERT_REQUIRED and context.protocol==ssl.PROTOCOL_TLS_CLIENT,"tls-context-postcheck")
    provider_recheck()
    raw=request("srpm","dl.fedoraproject.org",REPO_PATH+PACKAGE_HREF,SRPM_BYTES,context,SRPM_BYTES)
    provider_recheck()
    phase="srpm-header"
    payload,n,opened,rows=srpm_header(raw);del raw
    phase="srpm-gzip";provider_recheck();body=gzip_decompress(payload,n,opened);del payload
    provider_recheck()
    phase="srpm-cpio";spec,patches=cpio_recipe(body,rows);del body
    phase="srpm-recipe";receipt=recipe_evidence(spec,rows)
    phase="srpm-patch-targets";patchReceipt=patch_census(spec,patches,rows);del spec,patches
    remaining();need(attempted==["srpm"] and not networkPending,"request-roster");provider_recheck()
    phase="complete"
    print("HUB_FEDORA45_SRPM_PUBLIC_RECIPE_EVIDENCE "+receipt,flush=True)
    print("HUB_FEDORA45_SRPM_PATCH_TARGETS_EVIDENCE "+patchReceipt,flush=True)
    print("HUB_FEDORA45_SRPM_PUBLIC_RECIPE_OK historicalMetadataPin=true currentWholeSHA=true immutableHeader=true compressedDigest=true uncompressedDigest=true cpioRosterMatched=true recipeObserved=true patchTargetsObserved=true requests=1 closureKnown=true rpmSignature=false actualBuildFlagsProved=false targetExecuted=false artifactUploaded=false releaseAcceptance=false",flush=True)
try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","dns","tls","zstd-provider","zstd-kat","gzip-provider","gzip-kat","tls-context","srpm","srpm-header","srpm-gzip","srpm-cpio","srpm-recipe","srpm-patch-targets","complete") else "unknown"
    category=e.code if type(e) is Refused else "dns" if type(e) is socket.gaierror else "tls" if isinstance(e,ssl.SSLError) else "timeout" if isinstance(e,TimeoutError) else "transport" if isinstance(e,(OSError,http.client.HTTPException)) else "grammar" if isinstance(e,(ValueError,UnicodeError,ET.ParseError)) else "unexpected"
    print("HUB_FEDORA45_SRPM_PUBLIC_RECIPE_REFUSED phase="+safe_phase+" category="+category+" requests="+str(len(attempted))+" closureKnown="+str(not networkPending and not providerPending and not any(o["attempt"] for o in providerOwners)).lower()+" srpmRequestAttempted="+str(bool(attempted)).lower()+" rpmSignature=false actualBuildFlagsProved=false releaseAcceptance=false",flush=True)
    raise SystemExit(1)
