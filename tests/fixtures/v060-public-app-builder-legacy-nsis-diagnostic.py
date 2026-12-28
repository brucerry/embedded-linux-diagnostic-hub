#!/usr/bin/env python3
# Dormant fixed public npm legacy NSIS finite selection diagnosis only.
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
ROLE_BASES={"windows":"package/out/toolsets/windows","bin-download":"package/out/binDownload","bundled-tool":"package/out/util/bundledTool"}
def candidates(base):
    return (base,base+".js",base+".json",base+".node",base+"/index.js",base+"/index.json",base+"/index.node")
DESCRIPTORS=("package/package.json","package/out/package.json","package/out/toolsets/package.json","package/out/util/package.json")+tuple(x+"/package.json" for x in ROLE_BASES.values())
CANDIDATES=tuple(x for base in ROLE_BASES.values() for x in candidates(base))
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
def source_role(body,roles,types,role):
    mark(1,role);need(role in ROLE_BASES)
    def raw(p):
        need(p in roles);at,n=roles[p];return bytes(body[at:at+n])
    mark(2);j=strict_json(raw("package/package.json"),65536)
    mark(3);need(type(j) is dict and j.get("name")=="app-builder-lib" and j.get("version")=="26.15.3")
    need("exports" not in j and j.get("type","commonjs")=="commonjs")
    base=ROLE_BASES[role];parts=base.split("/")
    for i in range(2,len(parts)):
        p="/".join(parts[:i])+"/package.json"
        if p in types:
            mark(4);need(p in roles and not types[p])
            sub=strict_json(raw(p),16384)
            mark(5);need(type(sub) is dict and sub.get("type","commonjs")=="commonjs")
    mark(6);p=base+".js";need(p in roles and not types[p])
    need(all(q not in types for q in candidates(base) if q!=p) and base+"/package.json" not in types)
    b=raw(p);dig=hashlib.sha256(b).hexdigest();git=hashlib.sha1(("blob "+str(len(b))+"\0").encode()+b).hexdigest()
    mark(7)
    if role=="windows":need(len(b)==OBSERVED_MEMBER_BYTES and dig==OBSERVED_MEMBER_SHA256 and git==OBSERVED_MEMBER_GIT)
    mark(8);s=b.decode("utf-8","strict");need(not s.startswith("\ufeff") and "\x00" not in s)
    crlf="\r\n" in s
    if crlf:need("\r" not in s.replace("\r\n","") and "\n" not in s.replace("\r\n",""))
    else:need("\r" not in s)
    sep="\r\n" if crlf else "\n";terminal=s.endswith(sep);lines=s.split(sep)
    if terminal:lines.pop()
    mark(9);need(1<=len(lines)<=8192)
    mark(10)
    if role=="windows":need(len(lines)==259 and not crlf and not terminal)
    mark(9);need(all(len(l.encode("utf-8"))<=512 and all(c=="\t" or 32<=ord(c) and ord(c)!=127 and not 128<=ord(c)<=159 for c in l) for l in lines))
    return {"role":role,"bytes":len(b),"sha256":dig,"git":git,"lineEnding":"CRLF" if crlf else "LF","terminalNewline":terminal,"lines":lines,"sep":sep}
IDENT=r"[A-Za-z_$][A-Za-z0-9_$]{0,63}"
DECL=re.compile(r"^(?:async )?function ("+IDENT+r")\(|^const ("+IDENT+r") = ",re.ASCII)
REQUIRE=re.compile(r"^(?:const|let|var) ("+IDENT+r") = require\((['\"])([A-Za-z0-9_@./-]+)\2\);$",re.ASCII)
DOTTED=re.compile(r"\(0, ("+IDENT+r")\.("+IDENT+r")\)\(|(?<![A-Za-z0-9_$.])("+IDENT+r")\.("+IDENT+r")\(",re.ASCII)
LOCAL=re.compile(r"^\s*(?:return\s+|(?:const|let|var)\s+"+IDENT+r"\s*=\s*)(?:await\s+)?("+IDENT+r")\(",re.ASCII)
SCALAR=re.compile(r"^(?:const|let|var) ("+IDENT+r") = (['\"])([^'\"\\\x00-\x1f\x7f]*)\2;$",re.ASCII)
# Only two literal module identities observed from actual prior public header.
# No generic relative path calculation, package import, or I/O.
LINKS={"windows":{"../binDownload":"bin-download","../util/bundledTool":"bundled-tool"},
       "bin-download":{"./util/bundledTool":"bundled-tool"},
       "bundled-tool":{"../binDownload":"bin-download"}}
PRIOR={7,*range(10,18),*range(169,220)}
DROLE=0
DSTEP=0
SHAPE=[0]*7
PRESENCE=[0]*12
ROOT_VIEW=None
HELPER_STARTED=False
ROLE_ID={"windows":1,"bin-download":2,"bundled-tool":3}
def mark(step,role=None):
    global DROLE,DSTEP
    DSTEP=step
    if role is not None:DROLE=ROLE_ID[role]
def role_presence(types,roles):
    for k,(role,base) in enumerate(ROLE_BASES.items()):
        p=base+".js";parts=base.split("/")
        ancestors=["/".join(parts[:i])+"/package.json" for i in range(2,len(parts))]
        PRESENCE[k*4:k*4+4]=[int(p in roles and types.get(p) is False),int(any(x in types for x in candidates(base) if x!=p)),int("package/package.json" in roles),sum(x in types for x in ancestors)]
def root_shape(data,decl):
    name="getLegacyNsisBin";ls=data["lines"];SHAPE[0]=len(decl.get(name,[]))
    n=re.escape(name);word=re.compile(r"(?<![A-Za-z0-9_$])"+n+r"(?![A-Za-z0-9_$])")
    for i,l in enumerate(ls):
        if i%128==0:remaining()
        if i in PRIOR:continue
        if re.fullmatch(r"(?:async )?function "+n+r"\([^\r\n]*\) \{",l,re.ASCII):SHAPE[1]+=1
        elif re.fullmatch(r"const "+n+r" = (?:async )?(?:\([^\r\n]*\)|"+IDENT+r") => \{",l,re.ASCII):SHAPE[2]+=1
        elif re.fullmatch(r"const "+n+r" = (?:async )?(?:\([^\r\n]*\)|"+IDENT+r") => [^{}\r\n]+;",l,re.ASCII):SHAPE[3]+=1
        elif re.match(r"^const "+n+r" = ",l,re.ASCII):SHAPE[4]+=1
        elif re.match(r"^(?:(?:let|var|class) "+n+r"\b|(?:export )?(?:async )?function "+n+r"\b)",l,re.ASCII):SHAPE[5]+=1
        elif word.search(l):SHAPE[6]+=1
def declarations(data):
    out={}
    for i,l in enumerate(data["lines"]):
        if i%128==0:remaining()
        m=DECL.match(l)
        if m:
            name=m.group(1) or m.group(2)
            out.setdefault(name,[]).append(i)
    return out
def aliases(data):
    out={}
    for i,l in enumerate(data["lines"][:64]):
        m=REQUIRE.fullmatch(l)
        if m:
            need(m.group(1) not in out)
            out[m.group(1)]=(m.group(3),i)
    return out
def raw_cost(data,ix):
    ls=data["lines"];sep=data["sep"]
    return sum(len(ls[i].encode("utf-8"))+(len(sep) if i<len(ls)-1 or data["terminalNewline"] else 0) for i in ix)
def function_window(data,name,decl):
    mark(13)
    if name not in decl or len(decl[name])!=1:return None
    i=decl[name][0];ls=data["lines"];l=ls[i];n=re.escape(name)
    mark(14);ordinary=re.fullmatch(r"(?:async )?function "+n+r"\([^\r\n]*\) \{",l,re.ASCII)
    arrow=re.fullmatch(r"const "+n+r" = (?:async )?(?:\([^\r\n]*\)|"+IDENT+r") => \{",l,re.ASCII)
    expression=re.fullmatch(r"const "+n+r" = (?:async )?(?:\([^\r\n]*\)|"+IDENT+r") => [^{}\r\n]+;",l,re.ASCII)
    if expression:ix=[i]
    elif ordinary or arrow:
        mark(15);closing="}" if ordinary else "};"
        ends=[j for j in range(i+1,min(i+64,len(ls))) if ls[j]==closing]
        if not ends:return None
        end=ends[0]
        if end<=i+1 or not any(ls[j].strip() for j in range(i+1,end)) or not all(not ls[j] or ls[j][0] in " \t" for j in range(i+1,end)):return None
        ix=list(range(i,end+1))
    else:return None
    mark(16)
    if raw_cost(data,ix)>8192 or (data["role"]=="windows" and any(j in PRIOR for j in ix)):return None
    return ix
def root_only(d,ix):
    # Called only after the original root candidate and direct call budget
    # checks pass. Standalone root output must independently meet the same
    # lexical bounds plus stricter root-only limits; never changes main result.
    ls=d["lines"];sel={i:"function" for i in ix}
    constants=[]
    for i,l in enumerate(ls[:128]):
        if i in PRIOR:continue
        m=SCALAR.fullmatch(l)
        if m and "nsis" in m.group(1).lower():constants.append(i)
    if len(constants)>8 or raw_cost(d,constants)>2048:return None
    for i in constants:sel.setdefault(i,"constant")
    if any(i in PRIOR for i in sel) or len(sel)>=len(ls) or len(sel)>=sum(bool(l.strip()) for l in ls):return None
    cost=raw_cost(d,sel)
    if not 1<=len(sel)<=72 or cost>10240 or cost*2>d["bytes"]:return None
    out=[]
    for i in sorted(sel):
        l=ls[i]
        if not all(c=="\t" or 32<=ord(c)<=126 for c in l):return None
        out.append("HUB_PUBLIC_APP_BUILDER_LEGACY_DIAG_ROOT_LINE "+json.dumps({"memberRole":"windows","role":sel[i],"line":i+1,"text":l},ensure_ascii=True,separators=(",",":")))
    if sum(len(l)+1 for l in out)>20480:return None
    meta={"memberRole":"windows","bytes":d["bytes"],"sha256":d["sha256"],"git":d["git"],"selectedLines":len(out),"selectedBytes":cost,"lineEnding":d["lineEnding"],"terminalNewline":d["terminalNewline"],"functionStart":ix[0]+1,"functionEnd":ix[-1]+1,"rootOnlyCandidate":True,"fullSelectionPassed":False}
    summary=json.dumps(meta,ensure_ascii=True,separators=(",",":"))
    if len(summary)>1024:return None
    return out,summary
def lines_receipt(body,roles,types):
    global ROOT_VIEW,HELPER_STARTED
    role_presence(types,roles)
    data={};decl={};alias={};selected={};used_alias={};visited=set();queue=[("windows","getLegacyNsisBin",0)]
    counts={r:0 for r in ROLE_BASES};unresolved={"shape":0,"external":0,"local":0,"depth":0,"budget":0}
    windows=[]
    while queue:
        remaining();role,name,depth=queue.pop(0);key=(role,name)
        if key in visited:continue
        mark(19,role)
        if key!=("windows","getLegacyNsisBin"):HELPER_STARTED=True
        if len(visited)>=8 or counts[role]>=4:unresolved["budget"]+=1;continue
        visited.add(key);counts[role]+=1
        if role not in data:
            data[role]=source_role(body,roles,types,role);mark(11);decl[role]=declarations(data[role]);alias[role]=aliases(data[role]);selected[role]={};used_alias[role]=set()
            if role=="windows":
                root_shape(data[role],decl[role]);mark(12);need(alias[role].get("binDownload_1",("",-1))[0]=="../binDownload" and alias[role].get("bundledTool_1",("",-1))[0]=="../util/bundledTool")
        mark(17,role);d=data[role];ix=function_window(d,name,decl[role])
        if ix is None:
            if key==("windows","getLegacyNsisBin"):raise ValueError()
            unresolved["shape"]+=1;continue
        windows.append((role,name,ix[0]+1,ix[-1]+1))
        for i in ix:selected[role][i]="function"
        # Candidate references only. Unknown imports counted; never fetched.
        calls=set()
        for i in ix:
            l=d["lines"][i]
            for m in DOTTED.finditer(l):
                a=m.group(1) or m.group(3);f=m.group(2) or m.group(4)
                if a not in alias[role]:continue
                used_alias[role].add(a);spec=alias[role][a][0]
                target=LINKS[role].get(spec)
                if target is None:unresolved["external"]+=1;continue
                calls.add((target,f))
            m=LOCAL.match(l)
            if m:
                f=m.group(1)
                if f not in decl[role]:unresolved["local"]+=1
                else:calls.add((role,f))
        mark(18);need(len(calls)<=16)
        mark(19)
        for next_role,f in sorted(calls):
            if (next_role,f) in visited:continue
            if depth>=2:unresolved["depth"]+=1;continue
            if len(queue)>=16:unresolved["budget"]+=1;continue
            queue.append((next_role,f,depth+1))
        if key==("windows","getLegacyNsisBin"):ROOT_VIEW=root_only(d,ix)
    mark(20);need(windows and windows[0][0:2]==("windows","getLegacyNsisBin"))
    output=[];meta=[];raw_total=0
    for role in ROLE_BASES:
        remaining()
        if role not in data or not selected[role]:continue
        d=data[role];ls=d["lines"];sel=selected[role]
        if role!="windows":
            hdr=[alias[role][a][1] for a in used_alias[role]]
            mark(21,role);need(len(hdr)<=24 and raw_cost(d,hdr)<=4096)
            for i in hdr:sel.setdefault(i,"header")
        body_text="\n".join(ls[i] for i in sorted(sel) if sel[i]=="function")
        constants=[]
        for i,l in enumerate(ls[:128]):
            if role=="windows" and i in PRIOR:continue
            m=SCALAR.fullmatch(l)
            if m:
                key=m.group(1);lo=key.lower()
                if role=="windows":relevant="nsis" in lo
                else:relevant=any(k in lo for k in ("nsis","bin","cache")) and re.search(r"(?<![A-Za-z0-9_$])"+re.escape(key)+r"(?![A-Za-z0-9_$])",body_text) is not None
                if relevant:constants.append(i)
        mark(22,role);need(len(constants)<=8 and raw_cost(d,constants)<=2048)
        for i in constants:sel.setdefault(i,"constant")
        mark(23,role);need(role!="windows" or not any(i in PRIOR for i in sel))
        mark(24);need(len(sel)<len(ls) and len(sel)<sum(bool(l.strip()) for l in ls))
        mark(25);cost=raw_cost(d,sel);need(cost*2<=d["bytes"]);raw_total+=cost
        for i in sorted(sel):
            mark(26,role);l=ls[i];need(all(c=="\t" or 32<=ord(c)<=126 for c in l))
            output.append("HUB_PUBLIC_APP_BUILDER_LEGACY_LINE "+json.dumps({"memberRole":role,"role":sel[i],"line":i+1,"text":l},ensure_ascii=True,separators=(",",":")))
        meta.append({"memberRole":role,"bytes":d["bytes"],"sha256":d["sha256"],"git":d["git"],"lineEnding":d["lineEnding"],"terminalNewline":d["terminalNewline"],"sourceLines":len(ls),"selectedLines":len(sel),"selectedBytes":cost})
    mark(27);need(1<=len(output)<=160 and raw_total<=20480 and sum(len(l)+1 for l in output)<=40960)
    return output,{"members":meta,"functionCandidates":windows,"selectedLines":len(output),"selectedBytes":raw_total,"unresolved":unresolved,"builderUtilRequest":False,"cacheFormulaProved":False}
def main():
    global phase,DEADLINE
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1)
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REF")=="refs/heads/ci/v060-public-app-builder-legacy-nsis-diagnostic-20261228")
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
    phase="selection";outputs,meta=lines_receipt(body,roles,types);remaining()
    phase="evidence";summary=json.dumps(meta,ensure_ascii=True,separators=(",",":"));need(len(summary)<=4096)
    print("HUB_PUBLIC_APP_BUILDER_LEGACY_DIAG_OK archiveBytes="+str(n)+" archiveRows="+str(count)+" lockSRI=true physicalComplete=true historicalMemberExact=true shape="+",".join(str(x) for x in SHAPE)+" presence="+",".join(str(x) for x in PRESENCE)+" fullSelectionPassed=true sourceViewCandidate=false cacheFormulaProved=false builderUtilRequest=false framedEntityEOF=true sourceExecuted=false npmInvoked=false artifactUploaded=false installedParity=false providerAdmitted=false toolPathAdmitted=false release=false",flush=True)
try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","offline","download","dns","tls","http","digest","gzip","tar","selection","evidence") else "unknown"
    category=("dns" if type(e) is socket.gaierror else "tls" if isinstance(e,ssl.SSLError) else "timeout" if isinstance(e,TimeoutError) else "transport" if isinstance(e,(OSError,http.client.HTTPException)) else "grammar" if isinstance(e,(ValueError,zlib.error,UnicodeError)) else "unexpected")
    partial=phase=="selection" and HELPER_STARTED and ROOT_VIEW is not None and DEADLINE is not None and time.monotonic()<DEADLINE
    if partial:
        out,meta=ROOT_VIEW
        for line in out:print(line,flush=True)
        print("HUB_PUBLIC_APP_BUILDER_LEGACY_DIAG_ROOT_EVIDENCE "+meta,flush=True)
    print("HUB_PUBLIC_APP_BUILDER_LEGACY_DIAG_REFUSED phase="+safe_phase+" category="+category+" predicate="+str(DSTEP)+" role="+str(DROLE)+" shape="+",".join(str(x) for x in SHAPE)+" presence="+",".join(str(x) for x in PRESENCE)+" rootOnlyCandidate="+str(partial).lower()+" fullSelectionPassed=false cacheFormulaProved=false builderUtilRequest=false sourceExecuted=false npmInvoked=false artifactUploaded=false providerAdmitted=false toolPathAdmitted=false release=false",flush=True)
    raise SystemExit(1)
