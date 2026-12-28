#!/usr/bin/env python3
# Dormant official Fedora45 source repo metadata-only observation.
# No package content, downloads beyond three metadata roles, install, or artifact.
import hashlib,http.client,ipaddress,io,json,os,re,socket,ssl,sys,time,zlib
import xml.etree.ElementTree as ET

OWNER_APPROVED=True
BRANCH="refs/heads/ci/v060-fedora45-srpm-metalink-candidates-20261228"
METALINK_HOST="mirrors.fedoraproject.org"
METALINK_PATH="/metalink?repo=updates-released-source-f45&arch=x86_64"
REPO_PATH="/fedora/updates/45/Everything/source/tree/"
MIRRORS=("ftp.luis.uni-hannover.de","mirrors.kernel.org")
REPO_MD=REPO_PATH+"repodata/repomd.xml"
PACKAGE="xorg-x11-server"
PACKAGE_VERSION="21.1.26"
PACKAGE_RELEASE="1.fc45"
PACKAGE_NAME="xorg-x11-server-21.1.26-1.fc45.src.rpm"
PACKAGE_HREF="Packages/x/"+PACKAGE_NAME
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
        need(self.host in (METALINK_HOST,)+MIRRORS and self.port==443,"host")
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
    need(role=="metalink" and not attempted,"request-once")
    need(attempted==list(("metalink","repomd","primary")[:len(attempted)]),"request-order")
    if role=="metalink":need(host==METALINK_HOST and path==METALINK_PATH,"route")
    elif role=="repomd":need(host in MIRRORS and path==REPO_MD,"route")
    else:need(host in MIRRORS and re.fullmatch(re.escape(REPO_PATH)+r"repodata/[0-9a-f]{64}-primary\.xml\.gz",path) is not None,"route")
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
        need((len(cl)==1 and not te) or (not cl and te==["chunked"]),"http-framing")
        n=dec(cl[0],cap) if cl else None
        if expected is not None:need(n is None or n==expected,"http-size")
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
    # Candidate text only, never passed to DNS, a connection or a parser of
    # other metadata. No URI normalization: accept only literal canonical form.
    candidates=set()
    label=r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    host_pattern=label+r"(?:\."+label+r")*\.[a-z]{2,63}"
    prefix=r"(?:/[A-Za-z0-9][A-Za-z0-9._-]{0,63}){0,8}"
    suffix="/updates/45/Everything/source/tree/repodata/repomd.xml"
    for e in urls:
        need(e.tag==ML+"url","mirror-tag")
        u=scalar(e)
        if e.attrib.get("protocol")!="https" or e.attrib.get("type")!="https" or len(u)>512:
            continue
        m=re.fullmatch(r"https://("+host_pattern+r")("+prefix+re.escape(suffix)+r")",u)
        if m is None:continue
        host,path=m.groups()
        if len(host)>253 or len(path)>256:continue
        if host.rsplit(".",1)[1] in ("local","localhost","internal","invalid","test","example","onion","lan","home","arpa"):
            continue
        if host in ("example.com","example.net","example.org") or host.endswith((".example.com",".example.net",".example.org")):
            continue
        candidates.add((host,path))
    ordered=sorted(candidates)
    return ordered[:16],len(ordered),n,dig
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
    # Ubuntu22.04 system Python gzip only in this candidate. No unadmitted zstd
    # executable, module or alternate metadata fallback.
    need(href.endswith(".gz"),"primary-codec-unadmitted")
    return href,n,digest,on,opened
def decompress(raw,n,digest):
    dec=zlib.decompressobj(wbits=31);body=bytearray();pos=0
    while pos<len(raw):
        remaining();chunk=raw[pos:pos+65536];pos+=len(chunk)
        while chunk:
            remaining();before=len(chunk)
            b=dec.decompress(chunk,n+1-len(body));body.extend(b);need(len(body)<=n,"primary-open-cap")
            chunk=dec.unconsumed_tail
            need(not dec.unused_data and (len(chunk)<before or b),"primary-gzip-progress")
            if dec.eof:need(not chunk and pos==len(raw),"primary-gzip-trailing")
    need(dec.eof and not dec.unused_data and not dec.unconsumed_tail and len(body)==n and hashlib.sha256(body).hexdigest()==digest,"primary-open-digest")
    return bytes(body)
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
def main():
    global phase,DEADLINE
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1,"owner")
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("GITHUB_ACTOR_ID")=="88369201" and os.environ.get("GITHUB_REF")==BRANCH and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1","context")
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ),"environment")
    DEADLINE=time.monotonic()+180
    context=ssl.create_default_context()
    need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED and context.minimum_version>=ssl.TLSVersion.TLSv1_2,"tls-context")
    raw=request("metalink",METALINK_HOST,METALINK_PATH,MAX_SMALL,context)
    phase="metalink-parse"
    rows,count,n,dig=parse_metalink(raw)
    metalink_sha=hashlib.sha256(raw).hexdigest();del raw
    remaining();need(attempted==["metalink"] and not networkPending,"request-roster")
    phase="complete";need(count>0,"mirror-candidates-none")
    receipt={"candidateCount":count,"reportedCount":len(rows),"truncated":count>len(rows),
             "candidates":rows,"repomdBytes":n,"repomdSHA256":dig["sha256"],"metalinkSHA256":metalink_sha,
             "requests":1,"closureKnown":True,"candidateDNS":False,"candidateFetched":False,
             "publicAddressProved":False,"mirrorAdmitted":False,"srpmDownloaded":False,"releaseAcceptance":False}
    encoded=json.dumps(receipt,ensure_ascii=True,separators=(",",":"))
    need(len(encoded)<=10000,"candidate-output-cap")
    print("HUB_FEDORA45_XORG_SRPM_METALINK_CANDIDATES "+encoded,flush=True)
try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","metalink","dns","tls","metalink-parse","repomd","repomd-digest","repomd-parse","primary","primary-digest","primary-gzip","primary-parse","complete") else "unknown"
    category=e.code if type(e) is Refused else "dns" if type(e) is socket.gaierror else "tls" if isinstance(e,ssl.SSLError) else "timeout" if isinstance(e,TimeoutError) else "transport" if isinstance(e,(OSError,http.client.HTTPException)) else "grammar" if isinstance(e,(ValueError,zlib.error,UnicodeError,ET.ParseError)) else "unexpected"
    print("HUB_FEDORA45_XORG_SRPM_METADATA_REFUSED phase="+safe_phase+" category="+category+" requests="+str(len(attempted))+" closureKnown="+str(not networkPending).lower()+" srpmDownloaded=false releaseAcceptance=false",flush=True)
    raise SystemExit(1)
