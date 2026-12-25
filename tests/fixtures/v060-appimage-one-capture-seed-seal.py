#!/usr/bin/env python3
# Dedicated one-capture synthetic seed ciphertext only; no product execution.
import base64,hashlib,json,os,re,selectors,stat,subprocess,sys,time,zlib
from pathlib import Path
OWNER_SEED_HANDOFF_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
RID="1405501450"
OWNER_ID="88369201"
FROZEN="25940ec4a53b9fc16b681b75ffb31ee156298476"
FTREE="4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
REF="refs/heads/ci/v060-appimage-one-capture-seed-20261226"
WORKFLOW=".github/workflows/v060-appimage-one-capture-seed.yml"
CERT="tests/fixtures/v060-appimage-one-capture-seed-recipient.pem"
CERT_SIZE=1529
CERT_SHA="d77ef370cc6c4ad8aae816cb1289c78e8420a182f0c328bc506693918b1bf380"
CERT_GIT="99cc66c910f3f66e49bb9f566b8be8a1f4d5b367"
CERT_DER_SHA="afe360f52a3b4dab7a9546b9851959eca47b7c3897c682914a10b736585f2809"
CERT_RID_HEX="30293127302506035504030c1e487562206f6e652d63617074757265207365656420726563697069656e740210019c2c278e029eaa0314194eff73ca84"
CERT_NOT_BEFORE=1798228557
CERT_NOT_AFTER=1798314957
MANIFEST="seed-manifest.json"
BUNDLE="attestation.bundle.json"
CIPHER="hub-appimage-one-capture-seed.cms"
TAR="payload.tar"
MAX_PAYLOAD=2*1024**2
MAX_DER=MAX_PAYLOAD+8192
NODE_SHA="67ca5783febb8bf85736c79fcdd92c8d6d465a0eb2a082672bcdfa76a506751c"
ESBUILD_LOCK_SRI="sha512-4xTZr1FUmSoQW4XIWmit3tzQrUTZM+N3P0XV8xROKYF50XfI7xeO90+1bZvNwxIufQ9hDQVRJH5YhgPVF8A/HQ=="
RAW=b"hub-native-prewrite-cancel-fixture\n"
RAW_SHA="6ff9f93dc51cfd587154e052b3331696f18cc485705a170aa0dc5329c03181e9"
STAMP="2026-12-22T12:00:00.000Z"
UUID=re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")
OID=re.compile(r"[a-f0-9]{40}")
HASH=re.compile(r"[a-f0-9]{64}")
PHASE="authorization"
END=None
ACTIVE=False
CUSTODY_UNKNOWN=False
HELD=[]
class Refused(Exception):pass
def need(ok,code="refused"):
    if not ok:raise Refused(code)
def oid(raw):
    # Fixed byte OID comparison avoids accepting malformed encodings.
    return bytes.fromhex(raw)
AUTH=oid("2a864886f70d0109100117")
DATA=oid("2a864886f70d010701")
OAEP=oid("2a864886f70d010107")
MGF1=oid("2a864886f70d010108")
PSPEC=oid("2a864886f70d010109")
SHA256=oid("608648016503040201")
AES256GCM=oid("60864801650304012e")
def stamp(st): return (st.st_dev,st.st_ino,st.st_uid,st.st_mode,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
class DER:
    def __init__(self,fd,begin,end):
        self.fd=fd;self.at=begin;self.end=end
        need(0<=begin<=end<=MAX_DER,"der-range")
    def bytes_at(self,at,n):
        need(0<=n<=1024 and 0<=at<=self.end and n<=self.end-at,"der-read-range")
        b=self.fd[at:at+n] if isinstance(self.fd,bytes) else os.pread(self.fd,n,at);need(len(b)==n,"der-read");return b
    def take(self,expected):
        need(self.at+2<=self.end,"der-eof")
        head=self.bytes_at(self.at,2);tag,n=head
        need(tag==expected,"der-tag");self.at+=2
        if n&128:
            count=n&127
            need(1<=count<=4,"der-length")
            b=self.bytes_at(self.at,count);self.at+=count
            need(b[0]!=0,"der-length")
            n=int.from_bytes(b,"big");need(n>=128,"der-length")
        need(n<=self.end-self.at,"der-length")
        obj=DER(self.fd,self.at,self.at+n);self.at+=n
        return obj
    def exact(self,tag,data):
        obj=self.take(tag);need(obj.end-obj.at==len(data) and obj.bytes_at(obj.at,len(data))==data,"der-value")
    def done(self): need(self.at==self.end,"der-tail")
    def empty(self): return self.at==self.end
def alg(r,identity):
    a=r.take(0x30);a.exact(6,identity);return a
def hash_alg(r):
    a=alg(r,SHA256)
    if not a.empty(): a.exact(5,b"")
    a.done()
def envelope(fd,size,plain_bytes,expected_rid):
    # Fixed supported CMS AuthEnvelopedData, single RSA recipient, strict OAEP
    # SHA256/MGF1 SHA256, AES256GCM 96-bit nonce and 128-bit authentication tag.
    # Does not identify sender or authorize payload; independent attestation later.
    need(0<plain_bytes<=MAX_DER and 0<size<=MAX_DER and size>plain_bytes,"der-size")
    r=DER(fd,0,size);top=r.take(0x30);r.done();top.exact(6,AUTH)
    x=top.take(0xa0);top.done();a=x.take(0x30);x.done()
    a.exact(2,b"\0")
    recipset=a.take(0x31);k=recipset.take(0x30);recipset.done()
    k.exact(2,b"\0")
    rid=k.take(0x30)
    need(rid.end-rid.at==len(expected_rid) and rid.bytes_at(rid.at,len(expected_rid))==expected_rid,"recipient-rid")
    name=rid.take(0x30);need(name.end>name.at,"recipient-name")
    serial=rid.take(2);n=serial.end-serial.at
    need(1<=n<=21,"recipient-serial");z=serial.bytes_at(serial.at,n)
    need(not z[0]&128 and any(z) and (len(z)==1 or z[0]!=0 or z[1]&128),"recipient-serial")
    rid.done()
    oaep=alg(k,OAEP);params=oaep.take(0x30);oaep.done()
    h=params.take(0xa0);hash_alg(h);h.done()
    mg=params.take(0xa1);ma=alg(mg,MGF1);hash_alg(ma);ma.done();mg.done()
    if not params.empty():
        ps=params.take(0xa2);pa=alg(ps,PSPEC);pa.exact(4,b"");pa.done();ps.done()
    params.done()
    ek=k.take(4);need(ek.end-ek.at==384,"rsa-size");k.done()
    e=a.take(0x30);e.exact(6,DATA)
    enc=alg(e,AES256GCM);g=enc.take(0x30);enc.done()
    nonce=g.take(4);need(nonce.end-nonce.at==12,"gcm-nonce")
    g.exact(2,b"\x10");g.done()
    encrypted=e.take(0x80);need(encrypted.end-encrypted.at==plain_bytes,"gcm-size");e.done()
    mac=a.take(4);need(mac.end-mac.at==16,"gcm-tag");a.done()
    return mac.at

def cert_rid(pem):
    lines=pem.splitlines(keepends=True)
    need(len(lines)>=3 and lines[0]==b"-----BEGIN CERTIFICATE-----\n" and lines[-1]==b"-----END CERTIFICATE-----\n" and all(re.fullmatch(rb"[A-Za-z0-9+/=]{1,64}\n",x) for x in lines[1:-1]),"cert-pem")
    cert=base64.b64decode(b"".join(x[:-1] for x in lines[1:-1]),validate=True)
    r=DER(cert,0,len(cert));outer=r.take(0x30);r.done();tbs=outer.take(0x30)
    v=tbs.take(0xa0);v.exact(2,b"\x02");v.done()
    at=tbs.at;tbs.take(2);serial=cert[at:tbs.at]
    tbs.take(0x30)
    at=tbs.at;tbs.take(0x30);issuer=cert[at:tbs.at]
    need(0<len(issuer)+len(serial)<=1024,"cert-rid")
    return issuer+serial

def stamp(st): return (st.st_dev,st.st_ino,st.st_uid,st.st_gid,st.st_mode,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def parse(raw):
    def pairs(items):
        out={}
        for k,v in items:need(k not in out,"duplicate");out[k]=v
        return out
    def invalid(_):raise Refused()
    return json.loads(raw.decode("utf-8","strict"),object_pairs_hook=pairs,parse_constant=invalid)
def canonical(v):return json.dumps(v,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode("ascii")
def remain(limit=None):
    left=min(END,END if limit is None else limit)-time.monotonic();need(left>0);return left
def unknown():
    global CUSTODY_UNKNOWN
    CUSTODY_UNKNOWN=True
    try:print("HUB_SYNTHETIC_SEED_HANDOFF_CUSTODY_UNKNOWN",flush=True)
    except BaseException:pass
    while True:
        try:time.sleep(1)
        except BaseException:pass
def open_known(*args,**kwargs):
    try:return os.open(*args,**kwargs)
    except OSError:raise
    except BaseException:unknown()
def close_known(fd):
    try:os.close(fd)
    except BaseException:unknown()
def clean(fd):return not any(x.startswith("system.posix_acl") or x=="security.capability" for x in os.listxattr(fd))
def run(argv,cap=4*1024**2,seconds=15):
    global ACTIVE
    need(not ACTIVE and type(argv) is tuple and argv[0] in ("/usr/bin/git","/usr/bin/openssl") and 0<cap<=4*1024**2)
    lim=min(END,time.monotonic()+seconds);remain(lim);ACTIVE=True
    try:p=subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,close_fds=True,shell=False,
                          cwd=os.getcwd(),env={"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","HOME":"/nonexistent"})
    except BaseException:unknown()
    streams=(p.stdout,p.stderr);caps=(cap,4096);buf=[bytearray(),bytearray()]
    try:
        need(all(s is not None for s in streams))
        try:sel=selectors.DefaultSelector()
        except BaseException:unknown()
        try:
            for i,s in enumerate(streams):os.set_blocking(s.fileno(),False);sel.register(s,selectors.EVENT_READ,i)
            while sel.get_map():
                events=sel.select(remain(lim));need(bool(events))
                for key,event in events:
                    need(event==selectors.EVENT_READ);remain(lim);i=key.data
                    b=os.read(key.fileobj.fileno(),min(65536,caps[i]+1-len(buf[i])))
                    if not b:sel.unregister(key.fileobj);continue
                    buf[i].extend(b);need(len(buf[i])<=caps[i])
        finally:
            try:sel.close()
            except BaseException:unknown()
        code=p.wait(timeout=remain(lim));remain(lim)
    finally:
        for s in streams:
            try:s.close()
            except BaseException:unknown()
        if p.poll() is None:unknown()
        ACTIVE=False
    need(p.returncode==code==0 and not buf[1] and all(s.closed for s in streams));remain(lim)
    return bytes(buf[0])
def git(*args):return run(("/usr/bin/git",)+args)
def dir_id(path,private=True):
    s=os.lstat(path);need(os.path.isabs(path) and os.path.realpath(path,strict=True)==path and stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and s.st_gid==os.getgid())
    if private:need(stat.S_IMODE(s.st_mode)==0o700)
    else:need(not s.st_mode&0o022)
    fd=open_known(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:need(stamp(os.fstat(fd))==stamp(s) and clean(fd))
    finally:close_known(fd)
    return (s.st_dev,s.st_ino,s.st_uid,s.st_gid,s.st_mode)
def read_fd(fd,n):
    at=0;buf=bytearray()
    while at<n:
        remain();b=os.pread(fd,min(1024*1024,n-at),at);need(0<len(b)<=n-at);buf.extend(b);at+=len(b)
    need(os.pread(fd,1,n)==b"");return bytes(buf)
def held(path,cap,mode=None,stock=False):
    s=os.lstat(path)
    need(os.path.isabs(path) and os.path.realpath(path,strict=True)==path and stat.S_ISREG(s.st_mode) and s.st_uid==(0 if stock else os.getuid()) and s.st_gid==(0 if stock else os.getgid()) and (s.st_nlink>=1 if stock else s.st_nlink==1) and 0<s.st_size<=cap and not s.st_mode&0o7022)
    if mode is not None:need(stat.S_IMODE(s.st_mode)==mode)
    if stock:need(not os.access(path,os.W_OK,effective_ids=True))
    fd=open_known(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        need(stamp(os.fstat(fd))==stamp(s) and clean(fd));raw=read_fd(fd,s.st_size)
        need(stamp(os.fstat(fd))==stamp(os.lstat(path))==stamp(s) and clean(fd))
        val=(path,fd,stamp(s),raw);HELD.append(val)
    except BaseException:close_known(fd);raise
    return val
def reread(item):
    path,fd,ident,raw=item
    need(stamp(os.fstat(fd))==stamp(os.lstat(path))==ident and clean(fd) and read_fd(fd,len(raw))==raw and stamp(os.fstat(fd))==stamp(os.lstat(path))==ident and clean(fd))
    return raw
def release():
    if ACTIVE or CUSTODY_UNKNOWN:unknown()
    while HELD:
        _,fd,_,_=HELD.pop();close_known(fd)
def create(path,raw):
    fd=open_known(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and a.st_size==0 and stat.S_IMODE(a.st_mode)==0o600 and clean(fd))
        at=0
        while at<len(raw):
            remain();n=os.write(fd,raw[at:]);need(0<n<=len(raw)-at);at+=n
        os.fsync(fd);os.fchmod(fd,0o400);os.fsync(fd)
        b=os.fstat(fd);need((a.st_dev,a.st_ino)==(b.st_dev,b.st_ino) and b.st_size==len(raw) and stat.S_IMODE(b.st_mode)==0o400 and stamp(b)==stamp(os.lstat(path)) and clean(fd))
    finally:close_known(fd)
    item=held(path,len(raw),0o400);need(item[3]==raw and item[2]==stamp(b));return item
def identity():
    e=os.environ
    need(OWNER_SEED_HANDOFF_APPROVED is True and sys.argv[1:] in ([],["admit"]))
    need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules)
    need(os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid() and os.uname().machine=="x86_64" and
         not any(k.startswith("LD_") or k in ("OPENSSL_CONF","OPENSSL_MODULES","OPENSSL_ENGINES","OPENSSL_CONF_INCLUDE") for k in e) and not os.path.lexists("/etc/ld.so.preload"))
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==RID and e.get("GITHUB_REF")==REF and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_JOB")=="seed")
    commit=e.get("GITHUB_SHA","");runid=e.get("GITHUB_RUN_ID","")
    need(OID.fullmatch(commit) and re.fullmatch(r"[1-9][0-9]{0,19}",runid) and e.get("GITHUB_WORKFLOW_SHA")==commit)
    workspace=os.getcwd();need(e.get("GITHUB_WORKSPACE")==workspace and os.path.realpath(workspace,strict=True)==workspace)
    temp=e.get("RUNNER_TEMP","");dir_id(temp,False)
    need(git("rev-parse","HEAD")==commit.encode()+b"\n" and git("rev-list","--parents","-n","1","HEAD")==commit.encode()+b" "+FROZEN.encode()+b"\n" and git("rev-parse","HEAD^^{tree}")==FTREE.encode()+b"\n" and not git("status","--porcelain","--untracked-files=no"))
    tree=git("rev-parse","HEAD^{tree}")
    need(len(tree)==41 and OID.fullmatch(tree[:-1].decode("ascii")) and tree.endswith(b"\n"))
    return workspace,temp,commit,tree[:-1].decode("ascii"),runid
def closed(v,keys):
    need(type(v) is dict and set(v)==set(keys))
def limited_names(path,names):
    actual=[]
    with os.scandir(path) as rows:
        for row in rows:
            remain();need(len(actual)<len(names));actual.append(row.name)
    need(sorted(actual)==sorted(names));remain()
def verify_seed(seed,control,ident):
    _,_,commit,_,runid=ident
    m=held(seed+"/"+MANIFEST,65536,0o600);v=parse(m[3])
    keys=("schemaVersion","kind","frozenCommit","frozenTree","sourceCommit","runId","runAttempt","nodeVersion","nodeSHA256","esbuildLockVersion","esbuildLockIntegrity","esbuildSHA256","bundle","captureId","finalizedAt","rawBytes","rawSHA256","expectedReport","files","storeRetired","independentVerification","productRuntime","releaseAcceptance")
    closed(v,keys);need(list(v)==list(keys) and canonical(v)+b"\n"==m[3])
    need(type(v["schemaVersion"]) is int and v["schemaVersion"]==1 and v["kind"]=="hub-stock-positive-export-synthetic-seed" and v["frozenCommit"]==FROZEN and v["frozenTree"]==FTREE and v["sourceCommit"]==commit and v["runId"]==runid and v["runAttempt"]=="1")
    need(v["nodeVersion"]=="24.22.0" and v["nodeSHA256"]==NODE_SHA and v["esbuildLockVersion"]=="0.28.2" and v["esbuildLockIntegrity"]==ESBUILD_LOCK_SRI and HASH.fullmatch(v["esbuildSHA256"]))
    need(v["storeRetired"] is True and v["independentVerification"] is True and v["productRuntime"] is False and v["releaseAcceptance"] is False)
    b=v["bundle"];closed(b,("bytes","sha256","metafileSHA256"));need(type(b["bytes"]) is int and 0<b["bytes"]<=2*1024**2 and HASH.fullmatch(b["sha256"]) and HASH.fullmatch(b["metafileSHA256"]))
    cid=v["captureId"];need(type(cid) is str and UUID.fullmatch(cid))
    finalized=v["finalizedAt"];need(type(finalized) is str and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z",finalized))
    need(v["rawBytes"]==len(RAW)==35 and v["rawSHA256"]==sha(RAW)==RAW_SHA)
    cap=seed+"/captures-v1";leaf=cap+"/"+cid
    dirs=tuple((p,dir_id(p)) for p in (seed,cap,leaf,control))
    limited_names(seed,["captures-v1",MANIFEST]);limited_names(cap,["sequence.json",cid]);limited_names(leaf,["meta.json","raw.jsonl"]);limited_names(control,["expected-report.json"])
    paths=("captures-v1/sequence.json","captures-v1/"+cid+"/meta.json","captures-v1/"+cid+"/raw.jsonl")
    raw=tuple(held(seed+"/"+p,65536,0o600) for p in paths);seq,meta,journal=(x[3] for x in raw)
    need(seq==b'{"sequence":1}')
    header_record=dict(transport="serial",receiveTimeSource="local-client",runId="packaged-cancel-fixture",stepId="report",command="fixture only (not executed)",name="Packaged cancel fixture",startedAt=STAMP)
    capture=dict(schema=1,id=cid,sequence=1,header=header_record,state="complete",reason="prompt-observed",finalizedAt=finalized,failure=None,committedBytes=35,committedFrames=1,observations=1,firstReceivedAt=STAMP,lastReceivedAt=STAMP,observedBytes=35,pendingObservation=None)
    frame=dict(observation=0,receivedAt=STAMP,stream="serial",offset=0,totalBytes=35);b64=base64.b64encode(RAW).decode("ascii");crc=format(zlib.crc32(RAW)&0xffffffff,"08x")
    need(journal==canonical(dict(frame,bytes=b64,crc32=crc))+b"\n" and meta==canonical(dict(capture=capture,offset=len(journal))))
    scope=dict(ids=[cid],title="Selected Serial captures");summary=dict(captures=1,complete=1,incomplete=0,verifiedCommittedBytes=35)
    report=b'{"schemaVersion":3,"throughSequence":1,"scope":'+canonical(scope)+b',"captures":[{"schemaVersion":3,"capture":'+canonical(capture)+b',"outcome":null,"rawObservations":['+canonical(dict(frame,crc32=crc,base64=b64))+b'],"captureComplete":true,"verifiedCommittedBytes":35}\n],"summary":'+canonical(summary)+b'}\n'
    expected=held(control+"/expected-report.json",65536,0o600);need(expected[3]==report)
    need(v["expectedReport"]==dict(bytes=len(report),sha256=sha(report),throughSequence=1,**summary))
    need(v["files"]==[dict(path=p,bytes=len(x[3]),sha256=sha(x[3])) for p,x in zip(paths,raw)] and sum(len(x[3]) for x in raw)+len(m[3])<=4*65536)
    return m,raw,expected,dirs,cid
def check_seed(seed,control,proof):
    m,raw,expected,dirs,cid=proof
    for x in (m,*raw,expected):reread(x)
    need(all(dir_id(p)==v for p,v in dirs))
    limited_names(seed,["captures-v1",MANIFEST]);limited_names(seed+"/captures-v1",["sequence.json",cid]);limited_names(seed+"/captures-v1/"+cid,["meta.json","raw.jsonl"]);limited_names(control,["expected-report.json"])
def validate_bundle(raw,manifest_sha,ident):
    _,_,commit,_,runid=ident;j=parse(raw)
    need(type(j) is dict and j["mediaType"] in ("application/vnd.dev.sigstore.bundle.v0.1+json","application/vnd.dev.sigstore.bundle.v0.2+json","application/vnd.dev.sigstore.bundle.v0.3+json"))
    env=j["dsseEnvelope"];need(type(env) is dict and env["payloadType"]=="application/vnd.in-toto+json" and type(env["signatures"]) is list and len(env["signatures"])==1 and type(env["payload"]) is str and len(env["payload"])<=1024**2)
    p=base64.b64decode(env["payload"],validate=True);need(base64.b64encode(p).decode("ascii")==env["payload"])
    st=parse(p);need(st["_type"]=="https://in-toto.io/Statement/v1" and st["predicateType"]=="https://slsa.dev/provenance/v1")
    rows=st["subject"];need(type(rows) is list and len(rows)==1)
    got={}
    for row in rows:
        need(type(row) is dict and set(row)=={"name","digest"} and type(row["digest"]) is dict and set(row["digest"])=={"sha256"} and row["name"] not in got)
        got[row["name"]]=row["digest"]["sha256"]
    need(got=={MANIFEST:manifest_sha})
    # Structural binding only. Actual cryptographic verification is separate.
    pred=st["predicate"];bd=pred["buildDefinition"];rd=pred["runDetails"]
    need(bd["buildType"]=="https://actions.github.io/buildtypes/workflow/v1" and bd["externalParameters"]["workflow"]=={"repository":"https://github.com/"+REPO,"ref":REF,"path":WORKFLOW})
    gh=bd["internalParameters"]["github"];need(gh["event_name"]=="push" and gh["repository_id"]==RID and gh["repository_owner_id"]==OWNER_ID and gh["runner_environment"]=="github-hosted")
    deps=bd["resolvedDependencies"];need(type(deps) is list and len(deps)==1 and deps[0]=={"uri":"git+https://github.com/"+REPO+"@"+REF,"digest":{"gitCommit":commit}})
    need(rd["builder"]["id"]=="https://github.com/"+REPO+"/"+WORKFLOW+"@"+REF and rd["metadata"]["invocationId"]=="https://github.com/"+REPO+"/actions/runs/"+runid+"/attempts/1")
def field(n,width):return ("%0*o"%(width-1,n)).encode("ascii")+b"\0"
def header(name,n):
    h=bytearray(512);nb=name.encode("ascii");need(len(nb)<100 and 0<n<=MAX_PAYLOAD)
    h[:len(nb)]=nb;h[100:108]=field(0o400,8);h[108:116]=field(0,8);h[116:124]=field(0,8);h[124:136]=field(n,12);h[136:148]=field(0,12);h[148:156]=b" "*8;h[156:157]=b"0";h[257:263]=b"ustar\0";h[263:265]=b"00";h[329:337]=field(0,8);h[337:345]=field(0,8);h[148:156]=("%06o"%sum(h)).encode("ascii")+b"\0 ";return bytes(h)
def make_tar(rows):
    out=bytearray()
    for name,raw in rows:out.extend(header(name,len(raw)));out.extend(raw);out.extend(b"\0"*((-len(raw))%512))
    out.extend(b"\0"*1024);need(len(out)<=MAX_PAYLOAD);return bytes(out)
def check_tar(raw,rows):
    at=0;need(len(raw)<=MAX_PAYLOAD and len(raw)%512==0)
    for name,want in rows:
        h=raw[at:at+512];need(len(h)==512 and h[:100]==name.encode("ascii").ljust(100,b"\0") and h[100:124]==field(0o400,8)+field(0,8)+field(0,8) and h[124:136]==field(len(want),12) and h[136:148]==field(0,12))
        need(re.fullmatch(rb"[0-7]{6}\x00 ",h[148:156]) is not None and int(h[148:154],8)==sum(h[:148]+b" "*8+h[156:]))
        need(h[156:157]==b"0" and not any(h[157:257]) and h[257:265]==b"ustar\x0000" and not any(h[265:329]) and h[329:345]==field(0,8)*2 and not any(h[345:]))
        at+=512;end=at+len(want);pad=(-len(want))%512
        need(raw[at:end]==want and not any(raw[end:end+pad]));at=end+pad
    need(raw[at:]==b"\0"*1024)
def protected_tool(path):
    for p in ("/","/usr","/usr/bin"):
        a=os.lstat(p);need(stat.S_ISDIR(a.st_mode) and a.st_uid==0 and not a.st_mode&0o022 and not os.access(p,os.W_OK,effective_ids=True) and os.path.realpath(p,strict=True)==p)
    return held(path,16*1024**2,stock=True)
def main():
    global PHASE,END
    # A fresh actual receiver is mandatory. All four independent public pin formats
    # are empty in this dormant proposal; never substitute an earlier recipient.
    need(OWNER_SEED_HANDOFF_APPROVED is True and sys.argv[1:] in ([],["admit"]) and type(CERT_SIZE) is int and 0<CERT_SIZE<=16384 and HASH.fullmatch(CERT_SHA) and OID.fullmatch(CERT_GIT) and HASH.fullmatch(CERT_DER_SHA) and re.fullmatch(r"[a-f0-9]{2,2048}",CERT_RID_HEX) and len(CERT_RID_HEX)%2==0)
    need(CERT_NOT_BEFORE<=time.time()<CERT_NOT_AFTER)
    END=time.monotonic()+120
    PHASE="source";git_tool=protected_tool("/usr/bin/git");ident=identity();workspace,temp,commit,tree,runid=ident
    cert=held(workspace+"/"+CERT,16384)
    need(len(cert[3])==CERT_SIZE and sha(cert[3])==CERT_SHA and hashlib.sha1(("blob %d\0"%CERT_SIZE).encode()+cert[3],usedforsecurity=False).hexdigest()==CERT_GIT and git("rev-parse","HEAD:"+CERT)==CERT_GIT.encode()+b"\n")
    rid=cert_rid(cert[3]);der=base64.b64decode(b"".join(cert[3].splitlines()[1:-1]),validate=True)
    need(sha(der)==CERT_DER_SHA and rid.hex()==CERT_RID_HEX)
    if sys.argv[1:]==["admit"]:
        reread(cert);reread(git_tool);release();remain()
        print("HUB_SYNTHETIC_SEED_RECIPIENT_ADMITTED",flush=True);return
    root=os.environ["HUB_SEED_ROOT"];need(os.path.dirname(root)==temp and re.fullmatch(r"hub-one-capture-seed\.[A-Za-z0-9]{8}",os.path.basename(root)))
    root_id=dir_id(root)
    seed=root+"/seed";control=root+"/control"
    PHASE="input";proof=verify_seed(seed,control,ident);manifest,raw,expected,dirs,cid=proof;md=sha(manifest[3])
    bp=os.environ.get("HUB_ATTEST_BUNDLE","");p=Path(bp);need(p.is_absolute() and p.name=="attestation.json" and str(p.parent.parent)==temp and str(p.resolve(strict=True))==bp)
    bundle_id=dir_id(str(p.parent));bundle=held(bp,1024**2)
    PHASE="bundle";validate_bundle(bundle[3],md,ident)
    PHASE="tool";tool=protected_tool("/usr/bin/openssl")
    need(re.fullmatch(rb"OpenSSL 3\.[0-9]+\.[0-9]+[^\r\n]*\n",run(("/usr/bin/openssl","version"),1024)) is not None)
    output=root+"/sealed";os.umask(0o077);remain();os.mkdir(output,0o700);out_id=dir_id(output);limited_names(output,[])
    PHASE="archive"
    rows=((MANIFEST,manifest[3]),("sequence.json",raw[0][3]),("meta.json",raw[1][3]),("raw.jsonl",raw[2][3]),(BUNDLE,bundle[3]));payload=make_tar(rows);check_tar(payload,rows)
    archive=create(output+"/"+TAR,payload);check_tar(reread(archive),rows)
    check_seed(seed,control,proof)
    for x in (bundle,cert,tool):reread(x)
    need(dir_id(root)==root_id and dir_id(str(p.parent))==bundle_id and dir_id(output)==out_id);limited_names(output,[TAR])
    need(CERT_NOT_BEFORE<=time.time()<CERT_NOT_AFTER)
    PHASE="encrypt"
    cipher=output+"/"+CIPHER;need(not os.path.lexists(cipher))
    # One direct fixed stock command. DER stdout is bounded in the existing selector
    # pump with simultaneous stderr and normal EOF/child closure, never relayed.
    encrypted_raw=run(("/usr/bin/openssl","cms","-encrypt","-binary","-outform","DER","-aes-256-gcm","-in",output+"/"+TAR,"-recip",workspace+"/"+CERT,"-keyopt","rsa_padding_mode:oaep","-keyopt","rsa_oaep_md:sha256","-keyopt","rsa_mgf1_md:sha256"),MAX_DER,30)
    envelope(encrypted_raw,len(encrypted_raw),len(payload),rid)
    encrypted=create(cipher,encrypted_raw)
    PHASE="readback"
    check_seed(seed,control,proof)
    for x in (bundle,cert,tool,git_tool,archive,encrypted):reread(x)
    need(sha(manifest[3])==md and identity()==ident and dir_id(root)==root_id and dir_id(str(p.parent))==bundle_id and dir_id(output)==out_id)
    limited_names(output,[TAR,CIPHER])
    check_tar(archive[3],rows);envelope(encrypted[1],len(encrypted[3]),len(payload),rid);reread(git_tool)
    release();remain();need(CERT_NOT_BEFORE<=time.time()<CERT_NOT_AFTER)
    print("HUB_SYNTHETIC_SEED_HANDOFF_ENCRYPTED releaseAcceptance=false",flush=True)
if __name__=="__main__":
    try:main()
    except BaseException:
        if ACTIVE or CUSTODY_UNKNOWN:unknown()
        release()
        print("HUB_SYNTHETIC_SEED_HANDOFF_REFUSED phase="+PHASE,flush=True)
        raise SystemExit(1)
