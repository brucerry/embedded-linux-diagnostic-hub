#!/usr/bin/env python3
# Dedicated exact matching runtime-one fixture ciphertext only; no target execution.
import base64,hashlib,json,os,re,selectors,stat,subprocess,sys,time
from pathlib import Path
OWNER_LL_ENCRYPTED_HANDOFF_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
RID="1405501450"
OWNER_ID="88369201"
FROZEN="25940ec4a53b9fc16b681b75ffb31ee156298476"
FTREE="4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
REF="refs/heads/ci/v060-landlock-unix-fixture-runtime-one-handoff-20261226"
PARENT="4df3fb4bb00d0bbd07e97813532830cc5bf32cd0"
PTREE="72d64d539b835a4cda37eeb04b3aaad943b67dc3"
WORKFLOW=".github/workflows/v060-landlock-unix-fixture-compile-only.yml"
CERT="tests/fixtures/v060-landlock-unix-fixture-runtime1-recipient.pem"
CERT_SIZE=1562
CERT_SHA="d2152884cd7c4da3e3f1d9ce90d20d0670486016af0e2c308aee23c8d1ffaa7a"
CERT_GIT="01b4c75bc7550f24dc344f01c5fc05f2d1684f71"
HELPER="UXSCOPE.EXE"
ASSEMBLY="fixture.s"
OBJECT="fixture.o"
DISASSEMBLY="disassembly.txt"
MANIFEST="build-manifest.json"
BUNDLE="attestation.bundle.json"
CIPHER="hub-landlock-unix-fixture-runtime1-handoff.cms"
TAR="payload.tar"
MAX_PAYLOAD=2*1024**2
MAX_DER=MAX_PAYLOAD+8192
ORIGINAL={"sourceCommit":"8e933f9710c7649515e12f94634dab4fa3ac247b","sourceTree":"bd60c31a34916ae4bbd5eb9957c7766fd46c19d0","runId":"51941329469","runAttempt":"1","attestationId":"87079003","helperSHA256":"b9bb4696aed13db6b16d3f0588ee65a9b83786bf48c5d0c45b27da16e0b12307","manifestSHA256":"7ff620c08b8fa4e9eaf8603e3504c10cd26eba6d4d6d9fe9412744b9a55f52e1"}
OLD_EXPECTED=ORIGINAL["helperSHA256"]
ACTIVE_ORIGINAL={"sourceCommit":"4df3fb4bb00d0bbd07e97813532830cc5bf32cd0","sourceTree":"72d64d539b835a4cda37eeb04b3aaad943b67dc3","runId":"51944318682","runAttempt":"1","attestationId":"87085258","helperSHA256":"e7f7fe5ccc74f357bba31348cba345e77b921be54119e79b4228f339ff65170b","manifestSHA256":"1e639b233de89a36ce5b8092f1151279b75feacd2cc243035d644e83d281fd0d"}
EXPECTED=ACTIVE_ORIGINAL["helperSHA256"]
ORIGINAL_DISASSEMBLY_SHA="73628413d79e2c4ae78936400b8dd016da9d67358afd2e5e89f5e67f4d4d2653"
REVIEW_EVIDENCE_SHA="2b775cbe0f1337960ceb071c4811536afc36f92352497d5bba83034bb476f041"
WORD_OFFSET=0x3064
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
def canonical(v):return json.dumps(v,sort_keys=True,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode("ascii")+b"\n"
def remain(limit=None):
    left=min(END,END if limit is None else limit)-time.monotonic();need(left>0);return left
def unknown():
    global CUSTODY_UNKNOWN
    CUSTODY_UNKNOWN=True
    try:print("HUB_LL_ENCRYPTED_HANDOFF_CUSTODY_UNKNOWN",flush=True)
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
    e=os.environ;need(OWNER_LL_ENCRYPTED_HANDOFF_APPROVED is True and CERT_SIZE>0 and HASH.fullmatch(CERT_SHA) and OID.fullmatch(CERT_GIT) and len(sys.argv)==1)
    need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules)
    need(os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid() and os.uname().machine=="x86_64" and
         not any(k.startswith("LD_") or k in ("OPENSSL_CONF","OPENSSL_MODULES","OPENSSL_ENGINES","OPENSSL_CONF_INCLUDE") for k in e) and not os.path.lexists("/etc/ld.so.preload"))
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==RID and e.get("GITHUB_REF")==REF and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_JOB")=="linux")
    commit=e.get("GITHUB_SHA","");runid=e.get("GITHUB_RUN_ID","");tree=e.get("HUB_LL_TREE","");source=e.get("HUB_LL_SOURCE_MANIFEST_SHA256","")
    need(OID.fullmatch(commit) and OID.fullmatch(tree) and HASH.fullmatch(source) and re.fullmatch(r"[1-9][0-9]{0,19}",runid) and e.get("GITHUB_WORKFLOW_SHA")==commit)
    workspace=os.getcwd();need(e.get("GITHUB_WORKSPACE")==workspace and os.path.realpath(workspace,strict=True)==workspace)
    temp=e.get("RUNNER_TEMP","");dir_id(temp,False)
    need(git("rev-parse","HEAD")==commit.encode()+b"\n" and git("rev-list","--parents","-n","1","HEAD")==commit.encode()+b" "+PARENT.encode()+b"\n" and git("rev-parse","HEAD^^{tree}")==PTREE.encode()+b"\n" and git("rev-parse","HEAD^{tree}")==tree.encode()+b"\n" and not git("status","--porcelain","--untracked-files=no"))
    raw=git("ls-tree","-r","--full-tree","-z","HEAD")
    need(0<len(raw)<=4*1024**2 and raw.endswith(b"\0") and sha(raw)==source)
    return workspace,temp,commit,tree,source,runid
def validate_manifest(raw,helper_raw,assembly_raw,object_raw,disassembly_raw,old_raw,old_dis,ident):
    workspace,temp,commit,tree,source,runid=ident
    m=parse(raw);need(type(m) is dict and canonical(m)==raw)
    need(set(m)=={"schema","repo","repositoryId","ref","commit","tree","runId","runAttempt","sourceTreeDigest","frozenCommit","frozenTree","source","verifier","helper","assembly","object","disassembly","inspection","oldInspection","stock","original","activeOriginal","activeOriginalHelperDigestMatched","activeOriginalManifestDigestSignedOnly","activeOriginalManifestBodyVerifiedHere","activeOriginalAttestationCryptographicallyVerifiedHere","originalDisassemblySHA256","dormantReviewEvidenceSHA256","oldHelperDigestMatched","oldHelperBytes","runtimeWordOffset","oldRuntimeWordHex","newRuntimeWordHex","allOtherBytesIdentical","actualChangedByteCount","disassemblyIdentical","originalManifestBodyVerifiedHere","originalAttestationCryptographicallyVerifiedHere","independentPairMachineReviewRequired","runtimeFlagValue","runtimeExecutionAdmission","helperExecuted","policyApplied","releaseAcceptance"})
    need(m["schema"]=="hub-landlock-unix-fixture-runtime-one-handoff-v1" and m["repo"]==REPO and m["repositoryId"]==RID and m["ref"]==REF and m["frozenCommit"]==FROZEN and m["frozenTree"]==FTREE and m["commit"]==commit and m["tree"]==tree and m["sourceTreeDigest"]==source and m["runId"]==runid and type(m["runAttempt"]) is int and m["runAttempt"]==1)
    need(m["original"]==ORIGINAL and m["activeOriginal"]==ACTIVE_ORIGINAL and m["originalDisassemblySHA256"]==ORIGINAL_DISASSEMBLY_SHA and m["dormantReviewEvidenceSHA256"]==REVIEW_EVIDENCE_SHA)
    need(all(m[k] is True for k in ("activeOriginalHelperDigestMatched","activeOriginalManifestDigestSignedOnly","oldHelperDigestMatched","allOtherBytesIdentical","disassemblyIdentical","independentPairMachineReviewRequired")) and all(m[k] is False for k in ("activeOriginalManifestBodyVerifiedHere","activeOriginalAttestationCryptographicallyVerifiedHere","originalManifestBodyVerifiedHere","originalAttestationCryptographicallyVerifiedHere","runtimeExecutionAdmission","helperExecuted","policyApplied","releaseAcceptance")))
    need(type(m["oldHelperBytes"]) is int and m["oldHelperBytes"]==15000 and type(m["runtimeWordOffset"]) is int and m["runtimeWordOffset"]==WORD_OFFSET and type(m["actualChangedByteCount"]) is int and m["actualChangedByteCount"]==1 and type(m["runtimeFlagValue"]) is int and m["runtimeFlagValue"]==1 and m["oldRuntimeWordHex"]=="00000000" and m["newRuntimeWordHex"]=="01000000")
    need(m["source"]=={"bytes":16743,"sha256":"e3edacf87c647ad93671cd0f5cf5cb7e6ddc526044fb7e1520c73075d9e8fe35","git":"fc5d9fe7c9786f3338c1b76cda02210250b34011"} and m["verifier"]=={"bytes":10891,"sha256":"c07f15d3b8026b3834dcc3b1db987f191746a436294b988ce605f924156e735f","git":"499bc6788133f1c16f728fe68295c9897f2f191c"})
    for key,data,cap in (("helper",helper_raw,15000),("assembly",assembly_raw,524288),("object",object_raw,262144),("disassembly",disassembly_raw,2*1024**2)):
        row=m[key];need(type(row) is dict and set(row)=={"bytes","sha256"} and type(row["bytes"]) is int and 0<row["bytes"]==len(data)<=cap and row["sha256"]==sha(data))
    need(len(helper_raw)==len(old_raw)==15000 and sha(helper_raw)==EXPECTED and sha(old_raw)==OLD_EXPECTED and old_raw[WORD_OFFSET:WORD_OFFSET+4]==bytes(4) and helper_raw[WORD_OFFSET:WORD_OFFSET+4]==b"\x01\x00\x00\x00")
    need(old_raw[:WORD_OFFSET]==helper_raw[:WORD_OFFSET] and old_raw[WORD_OFFSET+4:]==helper_raw[WORD_OFFSET+4:] and [i for i,(a,b) in enumerate(zip(old_raw,helper_raw)) if a!=b]==[WORD_OFFSET])
    need(old_dis==disassembly_raw and sha(old_dis)==ORIGINAL_DISASSEMBLY_SHA)
    a=m["oldInspection"];b=m["inspection"]
    for flag,v in ((0,a),(1,b)):
        need(type(v) is dict and set(v)=={"textBytes","instructions","syscallSites","directSyscallNumberCandidates","candidateSyscallNumbers","staticByteCoverage","perSiteArgumentsProved","controlFlowProved","runtimeFlagZero","runtimeFlagValue","runtimeGateRetained","bodyRetained","targetExecuted"})
        need(type(v["syscallSites"]) is int and v["syscallSites"]==1 and type(v["directSyscallNumberCandidates"]) is int and v["directSyscallNumberCandidates"]==54 and type(v["textBytes"]) is int and v["textBytes"]==7449 and type(v["instructions"]) is int and v["instructions"]==1891 and type(v["candidateSyscallNumbers"]) is list and len(v["candidateSyscallNumbers"])<=35 and all(type(x) is int and x>=0 for x in v["candidateSyscallNumbers"]) and type(v["runtimeFlagValue"]) is int and v["runtimeFlagValue"]==flag and v["runtimeFlagZero"] is (flag==0) and all(v[k] is True for k in ("runtimeGateRetained","bodyRetained","staticByteCoverage")) and all(v[k] is False for k in ("perSiteArgumentsProved","controlFlowProved","targetExecuted")))
    need(all(a[k]==b[k] for k in a if k not in ("runtimeFlagZero","runtimeFlagValue")))
    st=m["stock"];need(type(st) is dict and set(st)=={"schema","trust","priorSourceCommit","priorSourceBlob","files","native","packages","scoped_binutils_edges"} and st["schema"]==1 and st["trust"]=="protected-current-hosted-stock-local-md5-not-independent-package-signature" and st["priorSourceCommit"]=="ccc4a64ecdb5806f3348f7c04d60684545a65f2c" and st["priorSourceBlob"]=="f0b222d3e723b06ec45662b425b98fdd79f8677d" and all(type(st[k]) is list and 0<len(st[k])<=384 for k in ("files","native","packages","scoped_binutils_edges")))
    return m
def validate_bundle(raw,expected_subjects,ident):
    _,_,commit,_,_,runid=ident;j=parse(raw)
    need(type(j) is dict and j["mediaType"] in ("application/vnd.dev.sigstore.bundle.v0.1+json","application/vnd.dev.sigstore.bundle.v0.2+json","application/vnd.dev.sigstore.bundle.v0.3+json"))
    env=j["dsseEnvelope"];need(type(env) is dict and env["payloadType"]=="application/vnd.in-toto+json" and type(env["signatures"]) is list and len(env["signatures"])==1 and type(env["payload"]) is str and len(env["payload"])<=1024**2)
    p=base64.b64decode(env["payload"],validate=True);need(base64.b64encode(p).decode("ascii")==env["payload"])
    st=parse(p);need(st["_type"]=="https://in-toto.io/Statement/v1" and st["predicateType"]=="https://slsa.dev/provenance/v1")
    rows=st["subject"];need(type(rows) is list and len(rows)==2)
    got={}
    for row in rows:
        need(type(row) is dict and set(row)=={"name","digest"} and type(row["digest"]) is dict and set(row["digest"])=={"sha256"} and row["name"] not in got)
        got[row["name"]]=row["digest"]["sha256"]
    need(got==expected_subjects and set(got)=={HELPER,MANIFEST})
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
    need(OWNER_LL_ENCRYPTED_HANDOFF_APPROVED is True and len(sys.argv)==1)
    need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules and os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid() and os.uname().machine=="x86_64")
    END=time.monotonic()+180
    PHASE="source";git_tool=protected_tool("/usr/bin/git");ident=identity();workspace,temp,commit,tree,source,runid=ident
    need(os.environ.get("HELPER_SHA")==EXPECTED and HASH.fullmatch(os.environ.get("MANIFEST_SHA","")))
    cert=held(workspace+"/"+CERT,16384)
    need(len(cert[3])==CERT_SIZE and sha(cert[3])==CERT_SHA and hashlib.sha1(("blob %d\0"%CERT_SIZE).encode()+cert[3],usedforsecurity=False).hexdigest()==CERT_GIT and git("rev-parse","HEAD:"+CERT)==CERT_GIT.encode()+b"\n")
    rid=cert_rid(cert[3])
    PHASE="input"
    build=temp+"/hub-landlock-unix-fixture-runtime-one";build_id=dir_id(build)
    oldbuild=temp+"/hub-landlock-unix-fixture-compile";oldbuild_id=dir_id(oldbuild)
    helper=held(build+"/"+HELPER,262144,0o700);manifest=held(build+"/"+MANIFEST,262144,0o400);md=sha(manifest[3])
    assembly=held(build+"/"+ASSEMBLY,524288,0o600);obj=held(build+"/"+OBJECT,262144,0o600);dis=held(build+"/"+DISASSEMBLY,2*1024**2,0o400)
    need(set(os.listdir(build))=={HELPER,MANIFEST,ASSEMBLY,OBJECT,DISASSEMBLY})
    oldhelper=held(oldbuild+"/"+HELPER,15000,0o700);olddis=held(oldbuild+"/"+DISASSEMBLY,2*1024**2,0o400)
    need(set(os.listdir(oldbuild))=={HELPER,ASSEMBLY,OBJECT,DISASSEMBLY})
    inputs=(helper,manifest,assembly,obj,dis,oldhelper,olddis)
    expected_subjects={HELPER:EXPECTED,MANIFEST:md}
    need(sha(helper[3])==EXPECTED and md==os.environ["MANIFEST_SHA"])
    validate_manifest(manifest[3],helper[3],assembly[3],obj[3],dis[3],oldhelper[3],olddis[3],ident)
    bp=os.environ.get("HUB_ATTEST_BUNDLE","");p=Path(bp);need(p.is_absolute() and p.name=="attestation.json" and str(p.parent.parent)==temp and str(p.resolve(strict=True))==bp)
    bundle_id=dir_id(str(p.parent));bundle=held(bp,1024**2)
    PHASE="bundle";validate_bundle(bundle[3],expected_subjects,ident)
    PHASE="tool";tool=protected_tool("/usr/bin/openssl")
    need(re.fullmatch(rb"OpenSSL 3\.[0-9]+\.[0-9]+[^\r\n]*\n",run(("/usr/bin/openssl","version"),1024)) is not None)
    root=temp+"/hub-landlock-unix-fixture-runtime1-handoff";os.umask(0o077);os.mkdir(root,0o700);root_id=dir_id(root);need(os.listdir(root)==[])
    PHASE="archive"
    rows=((HELPER,helper[3]),(MANIFEST,manifest[3]),(BUNDLE,bundle[3]));raw=make_tar(rows);check_tar(raw,rows)
    archive=create(root+"/"+TAR,raw);check_tar(reread(archive),rows)
    for x in inputs+(bundle,cert,tool):reread(x)
    need(dir_id(build)==build_id and dir_id(oldbuild)==oldbuild_id and dir_id(str(p.parent))==bundle_id and dir_id(root)==root_id)
    PHASE="encrypt"
    cipher=root+"/"+CIPHER;need(not os.path.lexists(cipher) and sorted(os.listdir(root))==[TAR])
    need(run(("/usr/bin/openssl","cms","-encrypt","-binary","-outform","DER","-aes-256-gcm","-in",root+"/"+TAR,"-out",cipher,"-recip",workspace+"/"+CERT,"-keyopt","rsa_padding_mode:oaep","-keyopt","rsa_oaep_md:sha256","-keyopt","rsa_mgf1_md:sha256"),1024,120)==b"")
    cf=open_known(cipher,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        a=os.fstat(cf);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and 0<a.st_size<=MAX_DER and not a.st_mode&0o7022 and stamp(a)==stamp(os.lstat(cipher)) and clean(cf))
        os.fchmod(cf,0o400);os.fsync(cf);b=os.fstat(cf);need((a.st_dev,a.st_ino,a.st_size)==(b.st_dev,b.st_ino,b.st_size) and stat.S_IMODE(b.st_mode)==0o400 and stamp(b)==stamp(os.lstat(cipher)) and clean(cf))
    finally:close_known(cf)
    encrypted=held(cipher,MAX_DER,0o400);need(encrypted[2]==stamp(b))
    PHASE="envelope";envelope(encrypted[1],len(encrypted[3]),len(raw),rid)
    PHASE="readback"
    for x in inputs+(bundle,cert,tool,git_tool,archive,encrypted):reread(x)
    need(sha(helper[3])==EXPECTED and sha(manifest[3])==md and set(os.listdir(build))=={HELPER,MANIFEST,ASSEMBLY,OBJECT,DISASSEMBLY} and set(os.listdir(oldbuild))=={HELPER,ASSEMBLY,OBJECT,DISASSEMBLY} and identity()==ident and dir_id(build)==build_id and dir_id(oldbuild)==oldbuild_id and dir_id(str(p.parent))==bundle_id and dir_id(root)==root_id and set(os.listdir(root))=={TAR,CIPHER})
    check_tar(archive[3],rows);envelope(encrypted[1],len(encrypted[3]),len(raw),rid);reread(git_tool)
    release();remain()
    print("HUB_LL_RUNTIME1_HANDOFF_ENCRYPTED activeOriginalSHA256Matched=true oldSHA256Matched=true allOtherBytesIdentical=true subjectCount=2 runtimeExecutionAdmission=false helperExecuted=false releaseAcceptance=false",flush=True)
if __name__=="__main__":
    try:main()
    except BaseException:
        if ACTIVE or CUSTODY_UNKNOWN:unknown()
        release()
        print("HUB_LL_RUNTIME1_HANDOFF_REFUSED phase="+PHASE,flush=True)
        raise SystemExit(1)
