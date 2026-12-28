#!/usr/bin/env python3
# Dormant one public NSIS release asset raw encoded-header metadata-only observation.
# No payload decoding, extraction, raw member enumeration, source execution, or artifact write.
import base64, hashlib, hmac, http.client, ipaddress, os, re, socket, ssl, sys, time, zlib, stat, struct, importlib.machinery

OWNER_APPROVED=True
HOST="api.github.com"
PATH="/repos/electron-userland/electron-builder-binaries/releases/assets/16428442"
ASSET_HOST="release-assets.githubusercontent.com"
ASSET_PREFIX="/github-production-release-asset/65527128/"
BRANCH="refs/heads/ci/v060-public-nsis-raw-header-20261228"
SIZE=1287512
SHA512_B64="VKMiizYdmNdJOWpRGz4trl4lD++BvYP2irAXpMilheUP0pc93iKlWAoP843Vlraj8YG19CVn0j+dCo/hURz9+Q=="
SHA512_HEX="54a3228b361d98d749396a511b3e2dae5e250fef81bd83f68ab017a4c8a585e50fd2973dde22a5580a0ff38dd596b6a3f181b5f42567d23f9d0a8fe1511cfdf9"
HISTORICAL_ARGUMENT="9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa"
DEADLINE=None
phase="authorization"
pending=False
requests=0
publisher_match=False
argument_match=False

class Refused(ValueError):
    def __init__(self,code):self.code=code

def need(ok,code="grammar"):
    if not ok:raise Refused(code)

def remaining():
    x=DEADLINE-time.monotonic()
    need(x>0)
    return min(x,20.0)

def redirect_target(location):
    need(type(location) is str and 1<=len(location)<=8192)
    prefix="https://"+ASSET_HOST+ASSET_PREFIX
    need(location.startswith(prefix))
    suffix=location[len(prefix):]
    m=re.fullmatch(r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\?([A-Za-z0-9._~%&=+:/-]{1,8000})",suffix)
    need(m is not None)
    query=m.group(2)
    need(re.search(r"%(?![0-9A-Fa-f]{2})",query) is None)
    # Return exact origin-form bytes as originally received, never decode or log.
    return ASSET_PREFIX+suffix

def public_ipv4(value):
    ip=ipaddress.ip_address(value)
    return ip.version==4 and ip.is_global and not (ip.is_private or ip.is_reserved or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified)

class OneAddressHTTPS(http.client.HTTPSConnection):
    def __init__(self,host,context):
        need(host in (HOST,ASSET_HOST))
        super().__init__(host,443,timeout=remaining(),context=context)
        self.raw_owner=None
        self.tls_owner=None
        self.connect_calls=0
    def connect(self):
        global phase
        self.connect_calls+=1
        need(self.connect_calls==1)
        phase="dns"
        rows=socket.getaddrinfo(self.host,443,family=socket.AF_INET,type=socket.SOCK_STREAM,proto=socket.IPPROTO_TCP)
        need(1<=len(rows)<=16)
        addresses=[]
        for family,typ,proto,canon,addr in rows:
            need(family==socket.AF_INET and typ==socket.SOCK_STREAM and proto==socket.IPPROTO_TCP and addr[1]==443 and public_ipv4(addr[0]))
            addresses.append(str(ipaddress.ip_address(addr[0])))
        chosen=sorted(set(addresses))[0]
        phase="tls"
        self.raw_owner=socket.socket(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP)
        self.raw_owner.settimeout(remaining())
        self.raw_owner.connect((chosen,443))
        need(self.raw_owner.getpeername()==(chosen,443))
        self.raw_owner.settimeout(remaining())
        self.tls_owner=self._context.wrap_socket(self.raw_owner,server_hostname=self.host)
        self.sock=self.tls_owner
        need(self.tls_owner.getpeername()==(chosen,443))
    def retire(self):
        try:
            self.close()
        finally:
            try:
                if self.tls_owner is not None:self.tls_owner.close()
            finally:
                if self.raw_owner is not None:self.raw_owner.close()
        need(self.sock is None and (self.tls_owner is None or self.tls_owner.fileno()==-1) and (self.raw_owner is None or self.raw_owner.fileno()==-1))

def request(host,target,context,first):
    global phase,pending,requests
    need(not pending and requests==(0 if first else 1))
    need((first and host==HOST and target==PATH) or (not first and host==ASSET_HOST and target.startswith(ASSET_PREFIX)))
    phase="request"
    pending=True
    conn=OneAddressHTTPS(host,context)
    r=None
    try:
        requests+=1
        conn.request("GET",target,headers={"Accept":"application/octet-stream","Accept-Encoding":"identity","User-Agent":"Hub-public-asset-review/1","Connection":"close"})
        r=conn.getresponse()
        phase="framing"
        headers=r.getheaders()
        need(len(headers)<=64)
        def values(name):return [v for k,v in headers if k.lower()==name]
        need(values("content-encoding") in ([],["identity"]) and not values("transfer-encoding") and not values("www-authenticate") and not values("proxy-authenticate"))
        cl=values("content-length")
        if r.status==302:
            phase="redirect"
            need(first and cl==["0"] and r.length==0 and len(values("location"))==1)
            target2=redirect_target(values("location")[0])
            need(r.read(1)==b"" and r.length==0)
            result=(target2,None)
        else:
            need(r.status==200 and cl==[str(SIZE)] and r.length==SIZE and not values("location") and values("content-type")==["application/octet-stream"])
            phase="body"
            raw=bytearray()
            while len(raw)<SIZE:
                need(conn.tls_owner is not None)
                conn.tls_owner.settimeout(remaining())
                b=r.read1(min(65536,SIZE-len(raw)))
                need(0<len(b)<=SIZE-len(raw))
                raw.extend(b)
            need(r.length==0 and r.read(1)==b"")
            result=(None,raw)
    finally:
        try:
            if r is not None:r.close()
        finally:
            conn.retire()
        need(r is None or r.isclosed())
        pending=False
    remaining()
    return result

def envelope(raw):
    n=len(raw)
    need(33<=n<=2*1048576)
    need(raw[:8]==b"7z\xbc\xaf\x27\x1c\x00\x04")
    def le(a,b):return int.from_bytes(raw[a:b],"little")
    need(zlib.crc32(raw[12:32])==le(8,12))
    off,size=le(12,20),le(20,28)
    need(off<=n-32 and 1<=size<=262144)
    start=32+off
    need(size==n-start)
    need(zlib.crc32(memoryview(raw)[start:n])==le(28,32))
    kind=raw[start]
    need(kind in (1,23))
    return "plain" if kind==1 else "encoded"

def test_envelope(kind,offset=3,tail=b""):
    next_header=bytes((kind,0))
    fields=offset.to_bytes(8,"little")+len(next_header).to_bytes(8,"little")+zlib.crc32(next_header).to_bytes(4,"little")
    return bytearray(b"7z\xbc\xaf\x27\x1c\x00\x04"+zlib.crc32(fields).to_bytes(4,"little")+fields+b"abc"+next_header+tail)

def rejected(fn,arg):
    try:fn(arg)
    except ValueError:return
    raise ValueError()

def offline():
    expected=base64.b64decode(SHA512_B64,validate=True)
    need(len(expected)==64 and expected.hex()==SHA512_HEX and base64.b64encode(expected).decode("ascii")==SHA512_B64)
    need(re.fullmatch(r"[0-9a-f]{64}",HISTORICAL_ARGUMENT) is not None)
    need(hashlib.sha512(b"abc").hexdigest()=="ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f")
    need(hashlib.sha256(b"abc").hexdigest()=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    need(zlib.crc32(b"123456789")==0xcbf43926)
    need(envelope(test_envelope(1))=="plain" and envelope(test_envelope(23))=="encoded")
    for ordinal in (0,7,8,32+3):
        bad=test_envelope(1);bad[ordinal]^=1;rejected(envelope,bad)
    rejected(envelope,test_envelope(1,offset=(1<<64)-1))
    rejected(envelope,test_envelope(1,tail=b"x"))
    rejected(envelope,test_envelope(0))
    uid="01234567-0123-0123-0123-0123456789ab"
    url="https://"+ASSET_HOST+ASSET_PREFIX+uid+"?a=b%2F&c=d"
    need(redirect_target(url)==ASSET_PREFIX+uid+"?a=b%2F&c=d")
    for bad in (url.replace("https:","http:"),url.replace(ASSET_HOST,ASSET_HOST+".example"),url.replace(ASSET_HOST,ASSET_HOST+":443"),url.replace("65527128","65527129"),url.replace(uid,"../"+uid),url.replace(uid,uid+"%2f"),url+"#x",url+"%Q0",url+"\r",url.split("?")[0],url+"x"*8192):
        rejected(redirect_target,bad)
    for bad in ("127.0.0.1","169.254.2.3","224.0.0.1","192.168.1.1","240.0.0.1","100.64.0.1","0.0.0.0"):
        need(not public_ipv4(bad))
    return expected

# Fixed stock Python3.14 extension admission. No package manager execution.
# Current protected runner installed-member parity only, not vendor provenance.
PROVIDER_APPROVED=True
LMOD="/usr/lib/python3.14/lib-dynload/_lzma.cpython-314-x86_64-linux-gnu.so"
LALIAS="/usr/lib/x86_64-linux-gnu/liblzma.so.5"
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
    need(re.fullmatch(r"liblzma\.so\.5\.[0-9]{1,3}\.[0-9]{1,3}",raw) is not None,"provider-alias-target")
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

# Only one direct in-memory raw LZMA2 header decoder; no archive payload reads.
MAX_HEADER=1048576
MAX_DICT=16*1048576
codec="unknown"
descriptor_complete=False
header_decoded=False
provider_ready=False

def admit_lzma():
    global provider,providerPending,providerMaps,provider_ready,phase
    phase="lzma-provider"
    need(PROVIDER_APPROVED and sys.version_info[:3]==(3,14,4) and sys.executable==PYEXE and os.readlink("/proc/self/exe")==PYEXE,"provider-python")
    need(sys.path==["/usr/lib/python314.zip","/usr/lib/python3.14","/usr/lib/python3.14/lib-dynload"] and "_lzma" not in sys.modules,"provider-python-path")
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
    lib=exact_alias(LALIAS)
    elf_dependencies(member(lib,("liblzma5:amd64",),4*1048576),("libc.so.6",),"liblzma.so.5")
    elf_dependencies(member(LMOD,("libpython3.14-stdlib:amd64","libpython3.14-stdlib"),2*1048576),("liblzma.so.5","libc.so.6"))
    spec=importlib.machinery.PathFinder.find_spec("_lzma",sys.path)
    need(spec is not None and spec.origin==LMOD and type(spec.loader) is importlib.machinery.ExtensionFileLoader,"provider-spec")
    before=own_maps()
    need(before.get(PYEXE)==providerFacts[PYEXE][0][:2] and before.get(LIBC)==providerFacts[LIBC][0][:2] and LMOD not in before,"provider-baseline")
    # Never introduce a new liblzma mapping: absent exact already mapped provider refuses pre-network.
    need(before.get(lib)==providerFacts[lib][0][:2] and [q for q in before if os.path.basename(q).startswith("liblzma.so")]==[lib],"provider-liblzma-baseline")
    providerPending=True
    import _lzma
    peek=own_maps()
    need(_lzma.__file__==LMOD and peek==dict(before,**{LMOD:providerFacts[LMOD][0][:2]}),"provider-loaded-roster")
    providerMaps=peek
    provider=_lzma
    need(type(provider.FORMAT_RAW) is int and type(provider.FILTER_LZMA2) is int,"provider-option")
    provider_recheck()
    phase="lzma-kat"
    fixture=bytes.fromhex("e0078003fd5d00051407625819cddd6e96637971a1ddeef8fa6de32788d3ffe49e20ce5191a41449f6b99d564c38155f0e12c3ebbca5cd0a571d243d523b1df86b3809b17bd4c52b9d8763e5ef98b4d75333cdccd2eda40e6de5f4ddd062be342aaa0bc50810852b812e17af39c962ea5a7241e2307f732272da4781de906375a5dba92e41086cb03cf603dd4f69d0c5b4ecec6734743622a6b86fb53f185e7db67d035b3aeb03a90a5b896c196716c832ed0bfb866ea285374093cd3654c375b009f91b9138fc5b1b1e34b31406504356a822f581787ee9b54e9c4b9fc6c325c86b3a7b36e7f7bd0502b4c4c3d3fdc3a85cfc40b1465fc890d9735598ad380507de374a8b4dd0b33b58ec87efaeb3654f2cb17a2c641179ee6a6c42021df2381f238936ce0bf0f5a9504b0fb31350d888d2a10804433fdb945f9a22e9e3651dde9ba1e83e4898103bc50323b59d3401e7c5ba2576a4399741e0228cc232e369c19dab33dfbefd446d371b9dabb5156f3a4a92db813617c24f991b0e8df30951ed8e95532f164db253040fc34ac6c7e4cbc5f4e76414e43d5e42fbd345d31ecd91a5d0478f2ef6f90b6226d99fc2fd6aa29ec45c0e1d4376e8d28a3f5e48ecaeeb3efeb8abd44971598cd44b3711f444d057a5beea4fbfd004fd6c10ae35d4551906f97baae0810fcfa36b7b95bd19a2f8e4a3084f2af1f1422dc7280e52fd40459fd31e3afd56b7045994eb5d83c4a5d7c0675898cf0fcd33005d6e17ecbda35986c5f375f62abd54ed412441d941e798ef14029afd6977eca08711d925c5eb8a3daec0c4c644808fa8d1bb71b2c0a0f5437170ee4ce3e5dc208422e980748305baf1c57e93c9f00163ce69789dedc5296c1629d103406c047f87a5796e1b0144aa3ad296b4b33fb0f9ce07eb8100e4c3f5255faed4f9ebe20d68b223d63751164482686ed1a35f3f71f0e2acf331379ed05f837cf1cab79553ab5712ffdd74f6394c01f27cda57daee73984c18b85fe82482ead6d146d40bcd6b0176668868c3aeb931c7519fa547d9cc1fe335b1dc797f498b63778e10724970023a19705fc876ce6122c1d99103bf65bea6b3a81418c3ab482a6d7dc2c19a7d3e6c25ce8499b364afd38215dfc1fc35664f679bfc8e5e260940ce9f064ab8b5861dda7b9faeb0ff028172927a8c4db7686fc95e9cb69caed1c9f4df5537d65c21ea0b946bb955647e98e7868a7a103be31de55047f8a4120577985ec4b1bbfbcfe07f033353660c20b1f64094e5a3b2a7109ac014c373b5785244f46057d9e5d3cf910d545a2d58bebfb5e2ee7c1abffb0891e1fc9a18a38bd65e89f55bef87d1061c37d6a2090951352f4053c035d25668414b0356430d9b93d64df1784faa4fedb93c0cda652ad007486b369f472ba129cd9c6c87dbe1e7ef4b7d8735aba01975f62a46b332000000")
    need(len(fixture)==1029 and hashlib.sha256(fixture).hexdigest()=="5b402bbaf7b91a1e2494681b0178118b8cdea03b297d65f8774a6e8b964faa30","provider-kat-input")
    filters=[{"id":provider.FILTER_LZMA2,"preset":3}]
    expected="b64857892c3f1ff008e910d6f8786bffb7f6651b7c5ea58ae3b7975d3ac119de"
    need(hashlib.sha256(decode_raw(fixture,1921,filters)).hexdigest()==expected,"provider-kat")
    for bad,n in ((fixture[:-1],1921),(fixture+b"x",1921),(fixture,1920)):
        try:decode_raw(bad,n,filters)
        except (Refused,provider.LZMAError):pass
        else:raise Refused("provider-kat-negative")
    provider_recheck()
    providerPending=False
    provider_ready=True

def decode_raw(raw,n,filters):
    need(provider is not None and 0<n<=MAX_HEADER and 0<len(raw)<=MAX_HEADER,"lzma-size")
    dec=provider.LZMADecompressor(format=provider.FORMAT_RAW,filters=filters)
    out=bytearray();pos=0;calls=0
    while not dec.eof:
        remaining();calls+=1;need(calls<=1024,"lzma-progress")
        if dec.needs_input:
            need(pos<len(raw),"lzma-truncated")
            end=min(pos+65536,len(raw))
            chunk=raw[pos:end];pos=end
        else:chunk=b""
        b=dec.decompress(chunk,min(65536,n+1-len(out)))
        need(type(b) is bytes,"lzma-output")
        out.extend(b);need(len(out)<=n,"lzma-output-cap")
        need(bool(chunk) or bool(b) or dec.eof or dec.needs_input,"lzma-progress")
    need(not dec.unused_data and pos==len(raw) and len(out)==n,"lzma-eof")
    remaining()
    return bytes(out)

class HeaderCursor:
    def __init__(self,raw):self.raw=raw;self.at=0
    def take(self,n):
        remaining()
        need(type(n) is int and 0<n<=len(self.raw)-self.at,"desc-bounds")
        v=self.raw[self.at:self.at+n];self.at+=n;return v
    def byte(self):return self.take(1)[0]
    def expect(self,n):need(self.byte()==n,"desc-tag")
    def peek(self):
        need(self.at<len(self.raw),"desc-bounds")
        return self.raw[self.at]
    def uint(self):
        first=self.byte();mask=0x80;v=0
        for i in range(8):
            if not first&mask:
                v|=(first&(mask-1))<<(8*i)
                need(i==0 or v>=1<<(7*i),"desc-uint-canonical")
                return v
            v|=self.byte()<<(8*i);mask>>=1
        need(v>=1<<56,"desc-uint-canonical")
        return v
    def digest(self):
        self.expect(0x0a)
        # Strict one stream CRC defined for all, no alternative bitmap encoding.
        self.expect(1)
        return int.from_bytes(self.take(4),"little")

def dict_size(prop):
    need(type(prop) is int and 0<=prop<40,"desc-prop")
    size=(2|(prop&1))<<(prop//2+11)
    need(4096<=size<=MAX_DICT,"desc-dict-cap")
    return size

def descriptor(raw):
    global codec,descriptor_complete
    need(envelope(raw)=="encoded","desc-not-encoded")
    start=32+int.from_bytes(raw[12:20],"little")
    c=HeaderCursor(memoryview(raw)[start:])
    c.expect(0x17);c.expect(0x06)
    pos=c.uint();need(c.uint()==1,"desc-stream-count")
    c.expect(0x09);packed=c.uint()
    need(pos<=start-32 and 0<packed<=MAX_HEADER and packed==start-32-pos,"desc-packed-range")
    packed_at=32+pos
    if c.peek()==0x0a:
        crc=c.digest()
        need(zlib.crc32(memoryview(raw)[packed_at:start])==crc,"desc-packed-crc")
    c.expect(0);c.expect(0x07);c.expect(0x0b)
    need(c.uint()==1,"desc-folder-count");c.expect(0)
    need(c.uint()==1,"desc-coder-count")
    flags=c.byte()
    need(flags&0xf0==0x20 and 1<=flags&0x0f<=8,"desc-coder-flags")
    method=bytes(c.take(flags&0x0f))
    codec="lzma2" if method==b"\x21" else "lzma1" if method==b"\x03\x01\x01" else "other"
    need(codec=="lzma2","desc-codec")
    need(c.uint()==1,"desc-property-size")
    dictionary=dict_size(c.byte())
    c.expect(0x0c);unpacked=c.uint()
    need(1<=unpacked<=MAX_HEADER,"desc-unpacked-cap")
    crc=c.digest() # mandatory one fully defined unpack CRC
    c.expect(0);c.expect(0)
    need(c.at==len(c.raw),"desc-trailing")
    descriptor_complete=True
    return packed_at,packed,unpacked,crc,dictionary

def synthetic_uint(n):
    need(0<=n<1<<14,"desc-fixture-uint")
    return bytes((n,)) if n<128 else bytes((0x80|(n>>8),n&255))

def synthetic_descriptor(prop=20,method=b"\x21",tail=b""):
    inner=b"\x17\x06"+synthetic_uint(3)+b"\x01\x09\x02\x00\x07\x0b\x01\x00\x01"+bytes((0x20|len(method),))+method+b"\x01"+bytes((prop,))+b"\x0c\x02\x0a\x01"+zlib.crc32(b"zz").to_bytes(4,"little")+b"\x00\x00"+tail
    fields=(5).to_bytes(8,"little")+len(inner).to_bytes(8,"little")+zlib.crc32(inner).to_bytes(4,"little")
    return bytearray(b"7z\xbc\xaf\x27\x1c\x00\x04"+zlib.crc32(fields).to_bytes(4,"little")+fields+b"abcxy"+inner)

def offline_descriptor():
    global codec,descriptor_complete
    need(dict_size(0)==4096 and dict_size(20)==4194304 and dict_size(24)==16777216,"desc-kat-dict")
    x=descriptor(synthetic_descriptor())
    need(x==(35,2,2,zlib.crc32(b"zz"),4194304) and codec=="lzma2" and descriptor_complete,"desc-kat")
    for bad in (synthetic_descriptor(prop=25),synthetic_descriptor(method=b"\x03\x01\x01"),synthetic_descriptor(tail=b"x")):
        codec="unknown";descriptor_complete=False
        try:descriptor(bad)
        except Refused:pass
        else:raise Refused("desc-kat-negative")
    codec="unknown";descriptor_complete=False


def main():
    global phase,DEADLINE,publisher_match,argument_match,header_decoded
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1)
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REF")==BRANCH)
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME","NETRC","NODE_AUTH_TOKEN","NPM_TOKEN","NPM_CONFIG_USERCONFIG") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
    DEADLINE=time.monotonic()+110
    phase="offline"
    expected=offline()
    offline_descriptor()
    admit_lzma()
    context=ssl.create_default_context()
    need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED)
    provider_recheck()
    target,raw=request(HOST,PATH,context,True)
    redirected=target is not None
    if redirected:
        need(raw is None and not pending)
        need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED)
        provider_recheck()
        again,raw=request(ASSET_HOST,target,context,False)
        target=None
        need(again is None)
    need(raw is not None and len(raw)==SIZE and requests==(2 if redirected else 1) and not pending)
    phase="digest"
    publisher_match=hmac.compare_digest(hashlib.sha512(raw).digest(),expected)
    need(publisher_match)
    argument_match=hmac.compare_digest(hashlib.sha256(raw).hexdigest(),HISTORICAL_ARGUMENT)
    need(argument_match)
    phase="descriptor"
    packed_at,packed,n,crc,dictionary=descriptor(raw)
    provider_recheck()
    phase="header-decode"
    body=decode_raw(bytes(memoryview(raw)[packed_at:packed_at+packed]),n,[{"id":provider.FILTER_LZMA2,"dict_size":dictionary}])
    need(zlib.crc32(body)==crc and body[0]==1 and body[-1]==0,"header-crc-boundary")
    header_decoded=True
    provider_recheck()
    digest=hashlib.sha256(body).hexdigest()
    remaining()
    print("HUB_PUBLIC_NSIS_RAW_HEADER_OK assetId=16428442 bytes="+str(SIZE)+" requests="+str(requests)+" redirect="+str(redirected).lower()+" publisherSHA512Match=true computedSHA256ArgumentMatch=true framedEntityEOF=true closureKnown=true envelopeCRC=true codec=lzma2 descriptorComplete=true decodedHeaderBytes="+str(n)+" decodedHeaderSHA256="+digest+" decodedHeaderCRC=true headerBoundary=true stockLocalPackageParity=true exactMappedProvider=true decoderKAT=true memberRoster=false payloadDecode=false extracted=false sourceExecuted=false vendorProviderTrust=false historicalEquivalence=false release=false",flush=True)

try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","offline","request","dns","tls","framing","redirect","body","digest","descriptor","header-decode","lzma-provider","lzma-kat") else "unknown"
    category=(e.code if type(e) is Refused else "dns" if type(e) is socket.gaierror else "tls" if isinstance(e,ssl.SSLError) else "timeout" if isinstance(e,TimeoutError) else "transport" if isinstance(e,(OSError,http.client.HTTPException)) else "grammar" if isinstance(e,(ValueError,zlib.error,UnicodeError)) else "unexpected")
    print("HUB_PUBLIC_NSIS_RAW_HEADER_REFUSED phase="+safe_phase+" category="+category+" requests="+str(requests)+" closureKnown="+str(not pending and not providerPending and not any(o["attempt"] for o in providerOwners)).lower()+" publisherSHA512Match="+str(publisher_match).lower()+" computedSHA256ArgumentMatch="+str(argument_match).lower()+" codec="+codec+" descriptorComplete="+str(descriptor_complete).lower()+" headerDecoded="+str(header_decoded).lower()+" stockDecoderReady="+str(provider_ready).lower()+" memberRoster=false payloadDecode=false extracted=false sourceExecuted=false vendorProviderTrust=false release=false",flush=True)
    raise SystemExit(1)
