#!/usr/bin/env python3
# Dormant fixed public npm compiled NSIS bundle resolver continuation only.
# Never execute or install archive contents; no files or artifacts written.
import base64, hashlib, hmac, http.client, ipaddress, json, os, re, socket, ssl, sys, time, zlib

OWNER_APPROVED=True
HOST="registry.npmjs.org"
PATH="/app-builder-lib/-/app-builder-lib-26.15.3.tgz"
SRI="2VnyWkqsP5v5XbBhL3tD5Syx8iNPBYsoU7kY4S2fz7wg8Rj/nztWKCUzGKaFRTv0Xwf3/H058CR1Kvtd/3lRow=="
MAX_RAW=32*1024*1024
MAX_TAR=128*1024*1024
OBSERVED_ARCHIVE_BYTES=1310397
OBSERVED_ARCHIVE_ROWS=487
OBSERVED_MEMBER_BYTES=13694
OBSERVED_MEMBER_SHA256="a6e3009ca9680aec48646793289224a8df26cfb9c8dafba1e3b08323f09a331b"
OBSERVED_MEMBER_GIT="8ac30ddbb6637079fc2490c3feba37ee6e1fc6aa"
BASE="package/out/toolsets/windows"
DESCRIPTORS=("package/package.json","package/out/package.json","package/out/toolsets/package.json",BASE+"/package.json")
CANDIDATES=(BASE,BASE+".js",BASE+".json",BASE+".node",BASE+"/index.js",BASE+"/index.json",BASE+"/index.node")
DEADLINE=None
phase="authorization"
def need(ok):
    if not ok:raise ValueError()
def remaining():
    x=DEADLINE-time.monotonic()
    need(x>0)
    return min(x,20.0)
class OneAddressHTTPS(http.client.HTTPSConnection):
    def connect(self):
        global phase
        phase="dns"
        need(not any(k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
        rows=socket.getaddrinfo(HOST,443,family=socket.AF_INET,type=socket.SOCK_STREAM,proto=socket.IPPROTO_TCP)
        need(1<=len(rows)<=16)
        addresses=[]
        for family,typ,proto,canon,addr in rows:
            need(family==socket.AF_INET and typ==socket.SOCK_STREAM and proto==socket.IPPROTO_TCP and addr[1]==443)
            ip=ipaddress.ip_address(addr[0]);need(ip.version==4 and ip.is_global and not ip.is_multicast)
            addresses.append(str(ip))
        chosen=sorted(set(addresses))[0]
        phase="tls"
        raw=socket.socket(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP)
        try:
            raw.settimeout(remaining());raw.connect((chosen,443))
            need(raw.getpeername()==(chosen,443))
            self.sock=self._context.wrap_socket(raw,server_hostname=HOST)
            need(self.sock.getpeername()==(chosen,443))
        except BaseException:
            raw.close();raise
def octal(field):
    need(re.fullmatch(rb" *[0-7]+[\x00 ]*",field) is not None)
    return int(field.strip(b" \x00"),8)
def cstr(field):
    pos=field.find(b"\x00")
    if pos<0:return field
    need(not any(field[pos:]))
    return field[:pos]
def safe_parts(p):
    parts=p.split("/")
    need(1<=len(parts)<=64 and parts[0]=="package")
    for x in parts:
        need(x and x not in (".","..") and len(x)<=255 and not x.endswith(("."," ")))
        need(not re.search(r'[\\<>:"|?*]',x) and not re.match(r"(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(?:\.|$)",x))
    return parts
def tar_fixed(blob):
    need(len(blob)%512==0 and len(blob)<=MAX_TAR)
    roles={};seen={};types={};physical=set();count=0;pos=0
    wanted=set(DESCRIPTORS+CANDIDATES)
    while pos+512<=len(blob):
        remaining();h=blob[pos:pos+512];pos+=512
        if h==bytes(512):
            need(pos+512<=len(blob) and not any(memoryview(blob)[pos:]))
            return count,roles,types
        count+=1;need(count<=40000)
        need(octal(h[148:156])==sum(h[:148])+8*32+sum(h[156:]))
        mode,uid,gid,size,mtime=(octal(h[a:b]) for a,b in ((100,108),(108,116),(116,124),(124,136),(136,148)))
        need(mode<=0o7777 and uid<=0xffffffff and gid<=0xffffffff and size<=MAX_TAR and mtime>=0)
        kind=h[156:157];need(kind in (b"0",b"\x00",b"5") and not any(h[157:257]))
        need(h[257:265]==b"ustar\x0000" and not any(h[500:512]))
        name=cstr(h[:100]);pr=cstr(h[345:500])
        if pr:name=pr+b"/"+name
        for fld in (h[265:297],h[297:329]):need(all(32<=v<=126 for v in cstr(fld)))
        for fld in (h[329:337],h[337:345]):need(not any(fld) or octal(fld)==0)
        need(name and len(name)<=4096 and all(32<=v<=126 for v in name))
        directory=kind==b"5"
        if directory:
            need(size==0)
            if name.endswith(b"/"):name=name[:-1]
        p=name.decode("ascii");parts=safe_parts(p);need(p not in physical);physical.add(p)
        need(len(parts)>1 or directory)
        for j in range(1,len(parts)+1):
            q="/".join(parts[:j]);fold=q.lower();is_dir=j<len(parts) or directory
            need(fold not in seen or seen[fold]==q)
            need(q not in types or types[q]==is_dir)
            seen[fold]=q;types[q]=is_dir
            need(len(types)<=80000)
        padded=(size+511)//512*512
        need(padded<=len(blob)-pos and not any(blob[pos+size:pos+padded]))
        if p in wanted:
            need(not directory and p not in roles)
            cap=65536 if p in DESCRIPTORS else 1024*1024
            need(0<size<=cap);roles[p]=(pos,size)
        pos+=padded
    raise ValueError()
def strict_json(b,cap):
    need(0<len(b)<=cap)
    def pairs(rows):
        out={}
        for k,v in rows:
            need(k not in out);out[k]=v
        return out
    def bad_constant(_):raise ValueError()
    # Small cap plus JSON parser recursion guard; no consumer dispatch.
    return json.loads(b.decode("utf-8","strict"),object_pairs_hook=pairs,parse_constant=bad_constant)
def selection(body,roles,types):
    def raw(p):
        need(p in roles);at,n=roles[p];return bytes(body[at:at+n])
    j=strict_json(raw(DESCRIPTORS[0]),65536)
    need(type(j) is dict and j.get("name")=="app-builder-lib" and j.get("version")=="26.15.3")
    need("exports" not in j and j.get("type","commonjs")=="commonjs")
    for p in DESCRIPTORS[1:3]:
        if p in types:
            need(p in roles and not types[p])
            sub=strict_json(raw(p),16384);need(type(sub) is dict and sub.get("type","commonjs")=="commonjs")
    # Conservative commonjs exact extensionless require: no direct file, directory
    # or alternate candidates. Only one ordinary explicit JS leaf accepted.
    p=BASE+".js";need(p in roles and not types[p])
    need(BASE not in types and all(q not in types for q in CANDIDATES if q!=p) and DESCRIPTORS[3] not in types)
    return p,raw(p)
def lines_receipt(p,b):
    need(len(b)==OBSERVED_MEMBER_BYTES and hashlib.sha256(b).hexdigest()==OBSERVED_MEMBER_SHA256 and hashlib.sha1(("blob "+str(len(b))+"\0").encode()+b).hexdigest()==OBSERVED_MEMBER_GIT)
    s=b.decode("utf-8","strict");need(not s.startswith("\ufeff") and "\x00" not in s)
    crlf="\r\n" in s
    if crlf:need("\r" not in s.replace("\r\n","") and "\n" not in s.replace("\r\n",""))
    else:need("\r" not in s)
    sep="\r\n" if crlf else "\n";terminal=s.endswith(sep)
    lines=s.split(sep)
    if terminal:lines.pop()
    need(len(lines)==259 and not crlf and not terminal)
    need(all(len(l.encode("utf-8"))<=512 and all(c=="\t" or 32<=ord(c) and ord(c)!=127 and not 128<=ord(c)<=159 for c in l) for l in lines))
    opening=re.compile(r"^(?:async )?function getNsisBundlePath\([^\r\n]*\) \{$",re.ASCII)
    hits=[i for i,l in enumerate(lines) if opening.fullmatch(l)]
    need(len(hits)==1);start=hits[0]
    ends=[i for i in range(start+1,min(start+64,len(lines))) if lines[i]=="}"]
    need(ends);end=ends[0]
    need(end>start+1 and any(lines[i].strip() for i in range(start+1,end)))
    need(all(not lines[i] or lines[i][0] in " \t" for i in range(start+1,end)))
    def raw_cost(ix):
        return sum(len(lines[i].encode("utf-8"))+(len(sep) if i<len(lines)-1 or terminal else 0) for i in ix)
    func=list(range(start,end+1));need(raw_cost(func)<=8192)
    # Only actual new function candidate and bounded fixed NSIS scalar context.
    # Previous public source lines (one-based) 8,11..18,186..220 must never recur.
    prior={7,*range(10,18),*range(185,220)}
    need(not any(i in prior for i in func))
    scalar=re.compile(r"^(?:const|let|var) ([A-Za-z_$][A-Za-z0-9_$]*) = (['\"])([^'\"\\\x00-\x1f\x7f]*)\2;$",re.ASCII)
    constants=[]
    for i in range(min(128,start)):
        m=scalar.fullmatch(lines[i])
        if i not in prior and m and "nsis" in m.group(1).lower():constants.append(i)
    need(len(constants)<=8 and raw_cost(constants)<=2048)
    selected={i:"constant" for i in constants};selected.update({i:"function" for i in func})
    need(not any(i in prior for i in selected))
    need(len(selected)<=96 and len(selected)<len(lines) and len(selected)<sum(bool(l.strip()) for l in lines))
    cost=raw_cost(selected);need(cost<=12288 and cost*2<=len(b))
    outputs=[]
    for i in sorted(selected):
        l=lines[i];need(all(c=="\t" or 32<=ord(c)<=126 for c in l))
        outputs.append("HUB_PUBLIC_APP_BUILDER_NSIS_BUNDLE_LINE "+json.dumps({"role":selected[i],"line":i+1,"text":l},ensure_ascii=True,separators=(",",":")))
    need(sum(len(l)+1 for l in outputs)<=24576)
    meta={"memberRole":"toolsets-windows-js","bytes":len(b),"sha256":hashlib.sha256(b).hexdigest(),"git":hashlib.sha1(("blob "+str(len(b))+"\0").encode()+b).hexdigest(),"lineEnding":"CRLF" if crlf else "LF","terminalNewline":terminal,"functionStart":start+1,"functionEnd":end+1,"sourceLines":len(lines),"selectedLines":len(outputs),"selectedBytes":cost}
    return outputs,meta
def main():
    global phase,DEADLINE
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1)
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REF")=="refs/heads/ci/v060-public-app-builder-nsis-bundle-20261228")
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME","NETRC","NODE_AUTH_TOKEN","NPM_TOKEN","NPM_CONFIG_USERCONFIG") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
    DEADLINE=time.monotonic()+110
    phase="offline"
    expected=base64.b64decode(SRI,validate=True);need(len(expected)==64 and base64.b64encode(expected).decode("ascii")==SRI)
    need(hashlib.sha512(b"abc").hexdigest()=="ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f")
    k=zlib.compressobj(wbits=31);d=zlib.decompressobj(wbits=31);x=k.compress(b"abc")+k.flush();need(d.decompress(x,4)==b"abc" and d.eof and not d.unused_data and not d.unconsumed_tail)
    context=ssl.create_default_context();need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED)
    phase="download";conn=OneAddressHTTPS(HOST,443,timeout=remaining(),context=context);r=None
    try:
        conn.request("GET",PATH,headers={"Accept-Encoding":"identity","User-Agent":"Hub-source-review/1"})
        r=conn.getresponse();phase="http";headers=r.getheaders();need(len(headers)<=64)
        def values(name):return [v for k,v in headers if k.lower()==name]
        cl=values("content-length")
        need(r.status==200 and len(cl)==1 and re.fullmatch(r"[1-9][0-9]{0,8}",cl[0]) and values("content-encoding") in ([],["identity"]) and not values("transfer-encoding") and not values("location") and not values("www-authenticate") and not values("proxy-authenticate"))
        n=int(cl[0]);need(n==OBSERVED_ARCHIVE_BYTES and n<=MAX_RAW)
        raw=bytearray()
        while len(raw)<n:
            conn.sock.settimeout(remaining()) if conn.sock is not None else remaining()
            b=r.read(min(65536,n-len(raw)));need(b);raw.extend(b)
        need(r.read(1)==b"" and r.isclosed())
    finally:
        try:
            if r is not None:r.close()
        finally:conn.close()
    need(r is not None and r.isclosed() and conn.sock is None)
    phase="digest";need(len(raw)==n and hmac.compare_digest(hashlib.sha512(raw).digest(),expected))
    phase="gzip";dec=zlib.decompressobj(wbits=31);body=bytearray()
    for at in range(0,len(raw),65536):
        remaining();chunk=raw[at:at+65536];part=dec.decompress(chunk,MAX_TAR-len(body)+1);body.extend(part)
        need(len(body)<=MAX_TAR and not dec.unused_data and not dec.unconsumed_tail)
        need(not dec.eof or at+len(chunk)==len(raw))
    need(dec.eof)
    phase="tar";count,roles,types=tar_fixed(body);need(count==OBSERVED_ARCHIVE_ROWS)
    phase="selection";p,b=selection(body,roles,types)
    phase="evidence";outputs,meta=lines_receipt(p,b);remaining()
    summary=json.dumps(meta,ensure_ascii=True,separators=(",",":"));need(len(summary)<=1024)
    for line in outputs:print(line,flush=True)
    print("HUB_PUBLIC_APP_BUILDER_NSIS_BUNDLE_EVIDENCE "+summary,flush=True)
    print("HUB_PUBLIC_APP_BUILDER_NSIS_BUNDLE_OK archiveBytes="+str(n)+" archiveRows="+str(count)+" lockSRI=true physicalComplete=true historicalMemberExact=true sourceViewCandidate=true framedEntityEOF=true sourceExecuted=false npmInvoked=false artifactUploaded=false installedParity=false providerAdmitted=false toolPathAdmitted=false release=false",flush=True)
try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","offline","download","dns","tls","http","digest","gzip","tar","selection","evidence") else "unknown"
    category=("dns" if type(e) is socket.gaierror else "tls" if isinstance(e,ssl.SSLError) else "timeout" if isinstance(e,TimeoutError) else "transport" if isinstance(e,(OSError,http.client.HTTPException)) else "grammar" if isinstance(e,(ValueError,zlib.error,UnicodeError)) else "unexpected")
    print("HUB_PUBLIC_APP_BUILDER_NSIS_BUNDLE_REFUSED phase="+safe_phase+" category="+category,flush=True)
    raise SystemExit(1)
