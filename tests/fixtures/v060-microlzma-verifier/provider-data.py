#!/usr/bin/env python3
"""Dormant one exact public signed-RPM data re-acquisition, no candidate execution or write."""
import hashlib,ipaddress,json,os,re,socket,ssl,stat,struct,sys,threading,time
OWNER_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
REF="refs/heads/ci/v060-microlzma-hosted-verifier-provider-data-20261227"
HOST="cli.github.com"
PATH="/packages/rpm/gh_2.108.0_linux_amd64.rpm"
RPM_BYTES=15902225
RPM_SHA="bad80687c1da7ef3b72c1e5e1dfec110c2aa45bef43c68f888465ee7c191ac80"
ELF_BYTES=41722016
ELF_SHA="2b97bfda7384af0f6015b4dbe90e5179e85d875e0f074d83b29a38c62ac11bba"
CONTENT_BYTES=42170145
CPIO_BYTES=42207628
PARSER="tests/fixtures/v060-microlzma-verifier/gh-rpm-parser.py"
PARSER_BYTES=11404
PARSER_SHA="6056f1f7eab8c1b0312b7cd2fcfbf0881d1fb97bd8739814789e1720edcc7ac3"
PARSER_GIT="1f09ed7e16c66c44af86f198baf8f67a2f4be04d"
ROOT="tests/fixtures/v060-microlzma-verifier/trusted_root.raw.json"
ROOT_BYTES=6787
ROOT_SHA="6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66"
ROOT_GIT="effb0a19e6a0b3f69b3f0a2c72b5c2a02a0ddeea"
ROOT_LINE_SHA="3c2cc7f357dc064ec527fdcd78da6e9245c21a381e1abaa0f2b62b186bcac1a1"
# Exact prior independently signed repository chain, not a new metadata freshness assertion.
PRIOR_CHAIN=(("repomd.xml",3073,"90d39c86fa5233e1f14abe48b53d351d0b596e12c130e8602e8f08a782bf8308"),("repomd.xml.asc",833,"f3e0b9c641ac766a5c2fa58833162b15c0b1ec644532f49810576c638463547d"),("keyring.gpg",4528,"6084d5d7bd8e288441e0e94fc6275570895da18e6751f70f057485dc2d1a811b"),("primary.xml.gz",908,"b2facc57896ac39ac01ca53bcbb8087bbb5082c55a5e5e836ff8be8c55a6af98"))
TUF_MIN=1798118382
TUF_MAX=1798723182
CA="/etc/ssl/certs/ca-certificates.crt"
CA_BYTES=167431
CA_SHA="742133091d157017530ca37f91e84e29103715e138980c2947b4daa63b1d91d2"
PY_BYTES=5941800
PY_SHA="badbe6a9bedb0a7c3ac0effa50119a7b55c20437fb921c67f871052f5d6467b9"
END=None
PHASE="authorization"
REQUESTS=0
HELD=[]
UNKNOWN=False
class Refused(Exception):pass
def need(ok):
    if not ok:raise Refused()
def remain(limit=None):
    v=min(END,END if limit is None else limit)-time.monotonic();need(v>0);return v
def park():
    global UNKNOWN
    UNKNOWN=True
    try:print("HUB_MLZ_HOSTED_PROVIDER_CUSTODY_UNKNOWN",flush=True)
    except BaseException:pass
    while True:
        try:time.sleep(1)
        except BaseException:pass
def known_open(name,flags,pfd=None):
    try:return os.open(name,flags,dir_fd=pfd)
    except OSError:raise
    except BaseException:park()
def close_known(fd):
    try:os.close(fd)
    except BaseException:park()
def close_all():
    while HELD:close_known(HELD.pop())
def stamp(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
def clean(fd):
    return not any(k.startswith("system.posix_acl") or k=="security.capability" for k in os.listxattr(fd))
def dirstamp(st):
    return stamp(st)[:5]
def hold_dir(path,owner,protected,parent=None):
    remain();need(path.startswith("/") and (path=="/" or all(x not in ("",".","..") for x in path[1:].split("/"))))
    if parent is None:need(path=="/");leaf="/";pfd=None
    else:check_dir(parent);need(os.path.dirname(path)==parent[0]);leaf=os.path.basename(path);pfd=parent[1]
    st=os.stat(leaf,dir_fd=pfd,follow_symlinks=False);need(stat.S_ISDIR(st.st_mode) and st.st_uid==owner and not st.st_mode&0o022)
    if protected:need(owner==st.st_gid==0 and not os.access(leaf,os.W_OK,dir_fd=pfd,effective_ids=True,follow_symlinks=False))
    f=known_open(leaf,os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW,pfd);HELD.append(f)
    v=(path,f,dirstamp(st),parent);check_dir(v);return v
def check_dir(v):
    remain();path,fd,ident,p=v
    if p is None:need(path=="/");leaf="/";pfd=None
    else:check_dir(p);leaf=os.path.basename(path);pfd=p[1]
    need(dirstamp(os.fstat(fd))==dirstamp(os.stat(leaf,dir_fd=pfd,follow_symlinks=False))==ident and clean(fd))
def protected_path(path,root):
    v=root
    for leaf in path[1:].split("/"):v=hold_dir(v[0].rstrip("/")+"/"+leaf,0,True,v)
    return v
def hold_blob(parent,name,owner,n,sha,git=None):
    remain();check_dir(parent);a=os.stat(name,dir_fd=parent[1],follow_symlinks=False)
    need(stat.S_ISREG(a.st_mode) and a.st_uid==owner and not a.st_mode&0o7022 and a.st_nlink==1 and a.st_size==n)
    f=known_open(name,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK,parent[1]);HELD.append(f);v=(parent,name,f,stamp(a),sha,git);read_blob(v);return v
def read_blob(v):
    parent,name,f,ident,sha,git=v;check_dir(parent)
    need(stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=parent[1],follow_symlinks=False))==ident and clean(f))
    n=ident[6];raw=bytearray()
    while len(raw)<n:
        remain();b=os.pread(f,min(65536,n-len(raw)),len(raw));need(b);raw.extend(b)
    need(os.pread(f,1,n)==b"" and hashlib.sha256(raw).hexdigest()==sha)
    if git is not None:need(hashlib.sha1(("blob %d\0"%n).encode()+raw,usedforsecurity=False).hexdigest()==git)
    need(stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=parent[1],follow_symlinks=False))==ident and clean(f));return bytes(raw)
def source_dir(root,ws):
    # Exact hosted checkout shape /home/runner/work/<repo>/<repo>; /home protected,
    # remaining directories UID runner, no alias and no group/other write.
    need(ws=="/home/runner/work/embedded-linux-diagnostic-hub/embedded-linux-diagnostic-hub")
    v=hold_dir("/home",0,True,root)
    for leaf in ws[len("/home/"):].split("/"):v=hold_dir(v[0]+"/"+leaf,os.getuid(),False,v)
    for leaf in ("tests","fixtures","v060-microlzma-verifier"):v=hold_dir(v[0]+"/"+leaf,os.getuid(),False,v)
    return v
def compact_root(raw):
    need(len(raw)==ROOT_BYTES and hashlib.sha256(raw).hexdigest()==ROOT_SHA);out=bytearray();quoted=False;escaped=False
    for b in raw:
        if quoted:
            out.append(b)
            if escaped:escaped=False
            elif b==92:escaped=True
            elif b==34:quoted=False
        elif b==34:quoted=True;out.append(b)
        elif b not in (9,10,13,32):out.append(b)
    need(not quoted and not escaped and json.loads(raw)==json.loads(out));out=bytes(out)+b"\n"
    need(len(out)==5748 and hashlib.sha256(out).hexdigest()==ROOT_LINE_SHA and out.count(b"\n")==1);return out
def resolve():
    result=[];error=[]
    def worker():
        try:result.extend(socket.getaddrinfo(HOST,443,socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP))
        except BaseException:error.append(True)
    deadline=min(END,time.monotonic()+10);t=threading.Thread(target=worker,daemon=False)
    t.start();t.join(remain(deadline))
    if t.is_alive():park()
    remain(deadline);need(not error and 1<=len(result)<=32);ips=[]
    for family,kind,proto,_,a in result:
        need(family==socket.AF_INET and kind==socket.SOCK_STREAM and proto==socket.IPPROTO_TCP and len(a)==2 and a[1]==443)
        ip=ipaddress.ip_address(a[0]);need(ip.version==4 and ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_loopback or ip.is_link_local or ip.is_unspecified));ips.append(ip)
    return (str(sorted(set(ips))[0]),443)
def exact_rpm(ctx,address):
    global REQUESTS
    need(REQUESTS==0);REQUESTS=1;lim=min(END,time.monotonic()+50)
    raw=socket.socket(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP);tls=None
    try:
        raw.settimeout(remain(min(lim,time.monotonic()+10)));raw.connect(address);need(raw.getpeername()==address)
        tls=ctx.wrap_socket(raw,server_hostname=HOST,do_handshake_on_connect=False,suppress_ragged_eofs=False)
        tls.settimeout(remain(lim));tls.do_handshake();need(tls.getpeername()==address and tls.selected_alpn_protocol() in (None,"http/1.1"))
        request=("GET "+PATH+" HTTP/1.1\r\nHost: "+HOST+"\r\nAccept-Encoding: identity\r\nUser-Agent: hub-rpm-data/1\r\nConnection: close\r\n\r\n").encode("ascii")
        tls.settimeout(remain(lim));tls.sendall(request)
        def recv(n):
            tls.settimeout(remain(lim));b=tls.recv(n);remain(lim);return b
        buf=b""
        while b"\r\n\r\n" not in buf:
            b=recv(min(4096,16388-len(buf)));need(b);buf+=b;need(len(buf)<=16388)
        hdr,body=buf.split(b"\r\n\r\n",1);rows=hdr.split(b"\r\n");need(len(hdr)<=16384 and 1<=len(rows)<=65 and re.fullmatch(rb"HTTP/1\.[01] 200(?: [\x20-\x7e]*)?",rows[0]))
        headers={}
        for line in rows[1:]:
            m=re.fullmatch(rb"([A-Za-z0-9!#$%&'*+\-.^_`|~]+):[ ]*([\x20-\x7e]*)",line);need(m is not None);name=m.group(1).lower();need(name not in headers);headers[name]=m.group(2).strip(b" ")
        need(b"location" not in headers and b"transfer-encoding" not in headers and headers.get(b"content-encoding",b"identity")==b"identity" and headers.get(b"content-length")==str(RPM_BYTES).encode() and len(body)<=RPM_BYTES)
        out=bytearray(body)
        while len(out)<RPM_BYTES:
            b=recv(min(65536,RPM_BYTES-len(out)));need(b);out.extend(b)
        need(recv(1)==b"" and len(out)==RPM_BYTES and hashlib.sha256(out).hexdigest()==RPM_SHA);return bytes(out)
    finally:
        try:
            if tls is not None:tls.close()
            raw.close()
        except BaseException:park()
def extract_historical(parser,rpm):
    # Prior actual detached signature and unique package row authenticated this EXACT whole
    # byte hash and sizes. No present rolling repomd lookup or generic metadata bypass.
    need(len(rpm)==RPM_BYTES and hashlib.sha256(rpm).hexdigest()==RPM_SHA and len(rpm)>=96 and rpm[:8]==b"\xed\xab\xee\xdb\x03\x00\x00\x00")
    sig_tags,sig_store,sigend=parser["header"](rpm,96);parser["uint_tag"](sig_tags,sig_store,1007,CONTENT_BYTES)
    start=(sigend+7)&~7;need(start<=len(rpm) and not any(rpm[sigend:start]))
    tags,store,payload=parser["header"](rpm,start)
    for tag,value in ((1000,"gh"),(1001,"2.108.0"),(1002,"1"),(1022,"x86_64"),(1124,"cpio"),(1125,"gzip")):parser["string_tag"](tags,store,tag,value)
    if 1003 in tags:parser["uint_tag"](tags,store,1003,0)
    parser["uint_tag"](tags,store,1009,CONTENT_BYTES);need(1046 not in tags)
    data=parser["gunzip"](rpm[payload:],parser["MAX_CPIO"]);need(len(data)==CPIO_BYTES and struct.unpack_from("<I",rpm,len(rpm)-4)[0]==CPIO_BYTES)
    binary=parser["archive_binary"](data);parser["elf_static"](binary);need(len(binary)==ELF_BYTES and hashlib.sha256(binary).hexdigest()==ELF_SHA);return binary
def main():
    global END,PHASE
    need(OWNER_APPROVED is True and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid() and sys.version_info[:2]==(3,10) and sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode and sys.executable=="/usr/bin/python3.10")
    need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("RUNNER_OS")=="Linux")
    need(not any(k.startswith(("LD_","SSL_CERT_","GH_TOKEN","GITHUB_TOKEN","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY")) for k in os.environ))
    END=time.monotonic()+120;need(TUF_MIN<=time.time()<TUF_MAX);PHASE="physical-source"
    root=hold_dir("/",0,True);src=source_dir(root,os.environ["GITHUB_WORKSPACE"]);p=hold_blob(src,os.path.basename(PARSER),os.getuid(),PARSER_BYTES,PARSER_SHA,PARSER_GIT);r=hold_blob(src,os.path.basename(ROOT),os.getuid(),ROOT_BYTES,ROOT_SHA,ROOT_GIT)
    py_dir=protected_path("/usr/bin",root);py=hold_blob(py_dir,"python3.10",0,PY_BYTES,PY_SHA);need(not os.access("python3.10",os.W_OK,dir_fd=py_dir[1],effective_ids=True,follow_symlinks=False) and stamp(os.stat("/proc/self/exe"))==py[3])
    ca_dir=protected_path("/etc/ssl/certs",root);ca=hold_blob(ca_dir,os.path.basename(CA),0,CA_BYTES,CA_SHA);need(not os.access(os.path.basename(CA),os.W_OK,dir_fd=ca_dir[1],effective_ids=True,follow_symlinks=False))
    PHASE="public-trust-root";root_raw=read_blob(r);line=compact_root(root_raw);parser_raw=read_blob(p);parser={"__builtins__":__builtins__};exec(compile(parser_raw,"<exact-prior-data-parser>","exec"),parser)
    PHASE="tls";ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);ctx.load_verify_locations(cadata=read_blob(ca).decode("ascii"));need(ctx.check_hostname and ctx.verify_mode==ssl.CERT_REQUIRED);address=resolve()
    PHASE="one-rpm-get";rpm=exact_rpm(ctx,address)
    PHASE="data-only-selected-elf";binary=extract_historical(parser,rpm)
    PHASE="final-readback";need(read_blob(p)==parser_raw and read_blob(r)==root_raw and compact_root(root_raw)==line and hashlib.sha256(read_blob(ca)).hexdigest()==CA_SHA and hashlib.sha256(rpm).hexdigest()==RPM_SHA and hashlib.sha256(binary).hexdigest()==ELF_SHA and hashlib.sha256(read_blob(py)).hexdigest()==PY_SHA and stamp(os.stat("/proc/self/exe"))==py[3] and REQUESTS==1 and TUF_MIN<=time.time()<TUF_MAX)
    close_all();remain();print("HUB_MLZ_HOSTED_PROVIDER_DATA_OK rpmBytes=15902225 rpmSHA256="+RPM_SHA+" elfBytes=41722016 elfSHA256="+ELF_SHA+" trustedRootSHA256="+ROOT_SHA+" trustedRootLineSHA256="+ROOT_LINE_SHA+" staticELF=true historicalSignedByteMatch=true currentRepoMetadataVerified=false canonicalTufLatest=false ghExecuted=false artifactUploaded=false targetExecuted=false releaseAcceptance=false",flush=True)
if __name__=="__main__":
    try:main()
    except BaseException:
        close_all();print("HUB_MLZ_HOSTED_PROVIDER_DATA_REFUSED phase="+PHASE,flush=True);raise SystemExit(1)
