#!/usr/bin/env python3
# Dormant purpose-limited original public attestation / machine evidence ciphertext producer.
import base64,hashlib,http.client,json,os,re,selectors,ssl,stat,subprocess,sys,time
from pathlib import Path
OWNER_MLZ_HANDOFF_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
RID="1405501450"
OWNER_ID="88369201"
FROZEN="25940ec4a53b9fc16b681b75ffb31ee156298476"
FTREE="4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
REF="refs/heads/ci/v060-microlzma-machine-evidence-20261226"
PARENT="bd9112fb305c50bd5b09c053ae67e8d867c0d797"
PTREE="6005b920f9ab36510c4578202610b95303e0105b"
ORIGINAL_REF="refs/heads/ci/v060-microlzma-freestanding-compile-only-20261226"
WORKFLOW=".github/workflows/v060-microlzma-freestanding-compile-only.yml"
CERT="tests/fixtures/v060-microlzma-machine-recipient.pem"
CERT_SIZE=1525
CERT_SHA="457400ebb58f2860b0fffa2bdfdcf7a0a4ca6963149b9f0065adb9041df30d50"
CERT_GIT="4f5698efe2e0b51ad1b1c12606231269258ff420"
CERT_DER_SHA="86063ac6ad12eed450fba972b5ca572c604940e4c632246349fcb18d25f75ec9"
CERT_SPKI_SHA="dd094b91cde01c939cc00ec2f7e5b2dce87bc6dcc329db5374316eb9546e8b5f"
CERT_NOT_BEFORE=1798307118
CERT_NOT_AFTER=1798479918
ORIGINAL={"MLZ.EXE":"4beb839fa90824c62b83874368142b37e9aee618ccf6e75c46717c32dbaea136","helper.i":"a210428f88e05f0ca9d14e80b6e27dc54f3243385712056534071b9bf4528c83","helper.s":"a793823d1a5e2b40792ab64be66ced2f57e24f8fdc9129a60b12c6c98b9b5f14","helper.su":"5092b4042830c71c978d679c38bd14b34d87d0cfe2a1888fdbb9e7411087b0b8","helper.o":"cf1e7cde7567a2b35f62c1af8e62dbc080a1f8a117a19a009b45c4fd22506a4b","disassembly.txt":"2dd943992371eb65ba50fef6091664bfec34dbec8419daf63d8b2f1f93df3a8c","build-manifest.json":"7171d4822171ea57dad6f2a345e6c601692a510adc710283c8f9c6084174d16e"}
MACHINE={k:v for k,v in ORIGINAL.items() if k!="build-manifest.json"}
CAPS={"helper.i":524288,"helper.s":1048576,"helper.su":65536,"helper.o":524288,"MLZ.EXE":524288,"disassembly.txt":2097152,"build-manifest.json":262144}
MODES={k:0o600 for k in CAPS}
MODES.update({"MLZ.EXE":0o700,"disassembly.txt":0o400,"build-manifest.json":0o400})
SOURCE_NAMES={"hub_microlzma.c","stddef.h","stdint.h","xz.h","xz_config.h","xz_dec_lzma2.c","xz_lzma2.h","xz_private.h"}
MAX_PAYLOAD=4*1024**2
MAX_DER=MAX_PAYLOAD+8192
TAR="payload.tar"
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
    encoded=b"".join(x[:-1] for x in lines[1:-1])
    cert=base64.b64decode(encoded,validate=True)
    need(base64.b64encode(cert)==encoded and hashlib.sha256(cert).hexdigest()==CERT_DER_SHA,"cert-der")
    r=DER(cert,0,len(cert));outer=r.take(0x30);r.done();tbs=outer.take(0x30)
    v=tbs.take(0xa0);v.exact(2,b"\x02");v.done()
    at=tbs.at;tbs.take(2);serial=cert[at:tbs.at]
    tbs.take(0x30)
    at=tbs.at;tbs.take(0x30);issuer=cert[at:tbs.at]
    validity=tbs.take(0x30);validity.exact(0x17,b"261226174518Z");validity.exact(0x17,b"261228174518Z");validity.done()
    tbs.take(0x30) # subject
    at=tbs.at;tbs.take(0x30);spki=cert[at:tbs.at]
    need(hashlib.sha256(spki).hexdigest()==CERT_SPKI_SHA,"cert-spki")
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
        # Retain live/unknown child and both readers: closing them can induce SIGPIPE.
        try:observed=p.poll()
        except BaseException:unknown()
        if observed is None:unknown()
        for s in streams:
            try:s.close()
            except BaseException:unknown()
        ACTIVE=False
    need(p.returncode==code==observed==0 and not buf[1] and all(s.closed for s in streams));remain(lim)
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
    e=os.environ;need(OWNER_MLZ_HANDOFF_APPROVED is True and CERT_SIZE==1525 and HASH.fullmatch(CERT_SHA) and OID.fullmatch(CERT_GIT) and len(sys.argv)==1)
    need(CERT_NOT_AFTER-CERT_NOT_BEFORE==172800 and CERT_NOT_BEFORE<=time.time()<=CERT_NOT_AFTER-86400,"cert-window")
    need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules)
    need(os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid() and os.uname().machine=="x86_64" and
         not any(k.startswith("LD_") or k in ("OPENSSL_CONF","OPENSSL_MODULES","OPENSSL_ENGINES","OPENSSL_CONF_INCLUDE") for k in e) and not os.path.lexists("/etc/ld.so.preload"))
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==RID and e.get("GITHUB_REF")==REF and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_ACTOR")=="brucerry" and e.get("GITHUB_JOB") in ("original","linux"))
    commit=e.get("GITHUB_SHA","");runid=e.get("GITHUB_RUN_ID","");tree=e.get("HUB_MLZ_TREE","");source=e.get("HUB_MLZ_SOURCE_MANIFEST_SHA256","")
    need(OID.fullmatch(commit) and OID.fullmatch(tree) and HASH.fullmatch(source) and re.fullmatch(r"[1-9][0-9]{0,19}",runid) and e.get("GITHUB_WORKFLOW_SHA")==commit)
    workspace=os.getcwd();need(e.get("GITHUB_WORKSPACE")==workspace and os.path.realpath(workspace,strict=True)==workspace)
    temp=e.get("RUNNER_TEMP","");dir_id(temp,False)
    need(git("rev-parse","HEAD")==commit.encode()+b"\n" and git("rev-list","--parents","-n","1","HEAD")==commit.encode()+b" "+PARENT.encode()+b"\n" and git("rev-parse","HEAD^^{tree}")==PTREE.encode()+b"\n" and git("rev-parse","HEAD^{tree}")==tree.encode()+b"\n" and not git("status","--porcelain","--untracked-files=no"))
    raw=git("ls-tree","-r","--full-tree","-z","HEAD")
    need(0<len(raw)<=4*1024**2 and raw.endswith(b"\0") and sha(raw)==source)
    return workspace,temp,commit,tree,source,runid
def validate_bundle(j,subjects,commit,ref,runid):
    need(type(j) is dict and j["mediaType"] in ("application/vnd.dev.sigstore.bundle.v0.1+json","application/vnd.dev.sigstore.bundle.v0.2+json","application/vnd.dev.sigstore.bundle.v0.3+json"))
    env=j["dsseEnvelope"];need(type(env) is dict and env["payloadType"]=="application/vnd.in-toto+json" and type(env["signatures"]) is list and len(env["signatures"])==1 and type(env["payload"]) is str and len(env["payload"])<=1024**2)
    p=base64.b64decode(env["payload"],validate=True);need(base64.b64encode(p).decode("ascii")==env["payload"])
    st=parse(p);need(st["_type"]=="https://in-toto.io/Statement/v1" and st["predicateType"]=="https://slsa.dev/provenance/v1")
    rows=st["subject"];need(type(rows) is list and len(rows)==7)
    got={}
    for row in rows:
        need(type(row) is dict and set(row)=={"name","digest"} and type(row["digest"]) is dict and set(row["digest"])=={"sha256"} and row["name"] not in got)
        got[row["name"]]=row["digest"]["sha256"]
    need(got==subjects)
    pred=st["predicate"];bd=pred["buildDefinition"];rd=pred["runDetails"]
    need(bd["buildType"]=="https://actions.github.io/buildtypes/workflow/v1" and bd["externalParameters"]["workflow"]=={"repository":"https://github.com/"+REPO,"ref":ref,"path":WORKFLOW})
    gh=bd["internalParameters"]["github"];need(gh["event_name"]=="push" and gh["repository_id"]==RID and gh["repository_owner_id"]==OWNER_ID and gh["runner_environment"]=="github-hosted")
    deps=bd["resolvedDependencies"];need(type(deps) is list and len(deps)==1 and deps[0]=={"uri":"git+https://github.com/"+REPO+"@"+ref,"digest":{"gitCommit":commit}})
    need(rd["builder"]["id"]=="https://github.com/"+REPO+"/"+WORKFLOW+"@"+ref and rd["metadata"]["invocationId"]=="https://github.com/"+REPO+"/actions/runs/"+runid+"/attempts/1")

def old_bundle(token):
    need(re.fullmatch(r"[A-Za-z0-9_]{20,512}",token) is not None)
    need(not any(k in os.environ for k in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","PYTHONHTTPSVERIFY","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE")))
    context=ssl.create_default_context()
    need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED)
    conn=http.client.HTTPSConnection("api.github.com",443,timeout=min(remain(),10),context=context)
    try:
        conn.request("GET","/repos/"+REPO+"/attestations/sha256:"+ORIGINAL["MLZ.EXE"],headers={"Accept":"application/vnd.github+json","Accept-Encoding":"identity","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2026-03-10","User-Agent":"hub-v060-microlzma-original-attestation"})
        token=None
        res=conn.getresponse()
        try:
            types=res.headers.get_all("Content-Type",[]);encodings=res.headers.get_all("Content-Encoding",[])
            need(res.status==200 and len(types)==1 and types[0].split(";",1)[0].strip().lower() in ("application/json","application/vnd.github+json"))
            need(not res.headers.get_all("Link",[]) and (not encodings or encodings==["identity"]))
            lengths=res.headers.get_all("Content-Length",[])
            tes=res.headers.get_all("Transfer-Encoding",[])
            if lengths:
                need(len(lengths)==1 and not tes and re.fullmatch(r"[1-9][0-9]{0,6}",lengths[0]) and int(lengths[0])<=1024**2)
            else:need(tes==["chunked"] and res.chunked)
            out=bytearray()
            while True:
                remain();b=res.read1(min(16384,1024**2+1-len(out)))
                if not b:break
                out.extend(b);need(len(out)<=1024**2)
            need(0<len(out)<=1024**2 and (not lengths or len(out)==int(lengths[0])))
        finally:res.close()
    finally:conn.close()
    j=parse(bytes(out));need(type(j) is dict and set(j)=={"attestations"} and type(j["attestations"]) is list and 1<=len(j["attestations"])<=16)
    matches=[]
    for a in j["attestations"]:
        need(type(a) is dict and type(a.get("bundle")) is dict)
        try:validate_bundle(a["bundle"],ORIGINAL,PARENT,ORIGINAL_REF,"51974899355")
        except (Refused,KeyError,TypeError,ValueError,UnicodeError):continue
        matches.append(a["bundle"])
    need(len(matches)==1)
    raw=canonical(matches[0]);need(0<len(raw)<=1024**2)
    validate_bundle(parse(raw),ORIGINAL,PARENT,ORIGINAL_REF,"51974899355")
    return raw

def validate_manifest(raw,items,ident):
    workspace,temp,commit,tree,source,runid=ident
    m=parse(raw);need(type(m) is dict and canonical(m)==raw)
    need(set(m)=={"schema","repo","repositoryId","ref","commit","tree","runId","runAttempt","sourceTreeDigest","frozenCommit","frozenTree","sources","outputs","disassembly","stack","inspection","stock","actualPerSiteArgsCfgStackReviewRequired","runtimeAdmission","helperExecuted","targetPayloadRead","releaseAcceptance"})
    need(m["schema"]=="hub-microlzma-compile-only-v1" and m["repo"]==REPO and m["repositoryId"]==RID and m["ref"]==REF and m["frozenCommit"]==FROZEN and m["frozenTree"]==FTREE and m["commit"]==commit and m["tree"]==tree and m["sourceTreeDigest"]==source and m["runId"]==runid and type(m["runAttempt"]) is int and m["runAttempt"]==1)
    need(m["actualPerSiteArgsCfgStackReviewRequired"] is True and all(m[k] is False for k in ("runtimeAdmission","helperExecuted","targetPayloadRead","releaseAcceptance")))
    src=m["sources"];need(type(src) is list and len(src)==len(SOURCE_NAMES))
    seen=set()
    for r in src:
        need(type(r) is dict and set(r)=={"path","bytes","sha256","git"} and type(r["path"]) is str and r["path"].startswith("tests/fixtures/v060-microlzma/"))
        name=r["path"].split("/")[-1];need(name in SOURCE_NAMES and name not in seen and r["path"]=="tests/fixtures/v060-microlzma/"+name);seen.add(name)
        source_item=held(workspace+"/"+r["path"],65536)
        source_copy=held(temp+"/hub-microlzma-compile/"+name,65536,0o400);need(source_copy[3]==source_item[3])
        need(type(r["bytes"]) is int and r["bytes"]==len(source_item[3]) and r["sha256"]==sha(source_item[3]) and r["git"]==hashlib.sha1(("blob %d\0"%len(source_item[3])).encode()+source_item[3],usedforsecurity=False).hexdigest() and git("rev-parse","HEAD:"+r["path"])==r["git"].encode()+b"\n")
    need(seen==SOURCE_NAMES)
    expected={k:{"bytes":len(items[k][3]),"sha256":sha(items[k][3])} for k in MACHINE}
    need(m["outputs"]=={k:v for k,v in expected.items() if k!="disassembly.txt"} and m["disassembly"]==expected["disassembly.txt"])
    v=m["inspection"];need(type(v) is dict and all(v[k] is True for k in ("runtimeFlagZero","staticByteCoverage","directTargetsInsideText","noUndefinedOrRelocations","noDynamicImports","wxSeparated")) and all(v[k] is False for k in ("perSiteArgumentsProved","controlFlowProved","targetExecuted")))
    st=m["stock"];need(type(st) is dict and st["trust"]=="protected-current-hosted-stock-local-md5-not-independent-package-signature")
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
    need(OWNER_MLZ_HANDOFF_APPROVED is True and len(sys.argv)==1)
    END=time.monotonic()+180
    PHASE="source";token=os.environ.pop("HUB_ORIGINAL_ATTESTATION_TOKEN",None);git_tool=protected_tool("/usr/bin/git");ident=identity();workspace,temp,commit,tree,source,runid=ident
    cert=held(workspace+"/"+CERT,16384)
    need(len(cert[3])==CERT_SIZE and sha(cert[3])==CERT_SHA and hashlib.sha1(("blob %d\0"%CERT_SIZE).encode()+cert[3],usedforsecurity=False).hexdigest()==CERT_GIT and git("rev-parse","HEAD:"+CERT)==CERT_GIT.encode()+b"\n")
    rid=cert_rid(cert[3])
    job=os.environ["GITHUB_JOB"]
    PHASE="input"
    if job=="original":
        need(type(token) is str)
        PHASE="original-lookup";raw=old_bundle(token);token=None
        rows=(("original.bundle.json",raw),)
        root=temp+"/hub-mlz-original-handoff";CIPHER="hub-mlz-original-attestation.cms"
        inputs=()
    else:
        need(job=="linux" and token is None)
        build=temp+"/hub-microlzma-compile";build_id=dir_id(build)
        items={k:held(build+"/"+k,CAPS[k],MODES[k]) for k in CAPS}
        need(set(os.listdir(build))==set(CAPS)|SOURCE_NAMES)
        expected={k:sha(v[3]) for k,v in items.items()}
        need({k:expected[k] for k in MACHINE}==MACHINE)
        env_names={"helper.i":"S0","helper.s":"S1","helper.su":"S2","helper.o":"S3","MLZ.EXE":"S4","disassembly.txt":"S5","build-manifest.json":"S6"}
        need(all(expected[k]==os.environ.get(env_names[k]) for k in expected))
        validate_manifest(items["build-manifest.json"][3],items,ident)
        bp=os.environ.get("HUB_ATTEST_BUNDLE","");p=Path(bp);need(p.is_absolute() and p.name=="attestation.json" and str(p.parent.parent)==temp and str(p.resolve(strict=True))==bp)
        bundle_id=dir_id(str(p.parent));bundle=held(bp,1024**2)
        PHASE="bundle";validate_bundle(parse(bundle[3]),expected,commit,REF,runid)
        rows=tuple((k,items[k][3]) for k in CAPS)+(("attestation.bundle.json",bundle[3]),)
        root=temp+"/hub-mlz-machine-handoff";CIPHER="hub-mlz-machine-evidence.cms"
        inputs=tuple(items.values())+(bundle,)
    PHASE="tool";tool=protected_tool("/usr/bin/openssl")
    need(re.fullmatch(rb"OpenSSL 3\.[0-9]+\.[0-9]+[^\r\n]*\n",run(("/usr/bin/openssl","version"),1024)) is not None)
    os.umask(0o077);os.mkdir(root,0o700);root_id=dir_id(root);need(os.listdir(root)==[])
    PHASE="archive";raw=make_tar(rows);check_tar(raw,rows)
    archive=create(root+"/"+TAR,raw);check_tar(reread(archive),rows)
    for x in tuple(HELD):reread(x)
    need(dir_id(root)==root_id)
    PHASE="encrypt";cipher=root+"/"+CIPHER;need(not os.path.lexists(cipher) and sorted(os.listdir(root))==[TAR])
    need(run(("/usr/bin/openssl","cms","-encrypt","-binary","-outform","DER","-aes-256-gcm","-in",root+"/"+TAR,"-out",cipher,"-recip",workspace+"/"+CERT,"-keyopt","rsa_padding_mode:oaep","-keyopt","rsa_oaep_md:sha256","-keyopt","rsa_mgf1_md:sha256"),1024,120)==b"")
    cf=open_known(cipher,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        a=os.fstat(cf);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and 0<a.st_size<=MAX_DER and not a.st_mode&0o7022 and stamp(a)==stamp(os.lstat(cipher)) and clean(cf))
        os.fchmod(cf,0o400);os.fsync(cf);b=os.fstat(cf);need((a.st_dev,a.st_ino,a.st_size)==(b.st_dev,b.st_ino,b.st_size) and stat.S_IMODE(b.st_mode)==0o400 and stamp(b)==stamp(os.lstat(cipher)) and clean(cf))
    finally:close_known(cf)
    encrypted=held(cipher,MAX_DER,0o400);need(encrypted[2]==stamp(b))
    PHASE="envelope";envelope(encrypted[1],len(encrypted[3]),len(raw),rid)
    PHASE="readback"
    for x in tuple(HELD):reread(x)
    if job=="linux":need(dir_id(build)==build_id and dir_id(str(p.parent))==bundle_id and set(os.listdir(build))==set(CAPS)|SOURCE_NAMES)
    need(identity()==ident and dir_id(root)==root_id and set(os.listdir(root))=={TAR,CIPHER})
    check_tar(archive[3],rows);envelope(encrypted[1],len(encrypted[3]),len(raw),rid);reread(git_tool)
    ciphertext_sha=sha(encrypted[3]);ciphertext_size=len(encrypted[3])
    need(HASH.fullmatch(ciphertext_sha) and 0<ciphertext_size<=MAX_DER)
    release();remain()
    PHASE="output"
    op=os.environ["GITHUB_OUTPUT"];a=os.lstat(op)
    need(os.path.isabs(op) and os.path.realpath(op,strict=True)==op and stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and not a.st_mode&0o7022)
    of=open_known(op,os.O_WRONLY|os.O_APPEND|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        need(stamp(os.fstat(of))==stamp(a) and clean(of))
        payload=("ciphertext_sha256="+ciphertext_sha+"\nciphertext_size="+str(ciphertext_size)+"\n").encode("ascii")
        need(os.write(of,payload)==len(payload))
    finally:close_known(of)
    remain()
    print("HUB_MLZ_HANDOFF_ENCRYPTED job="+job+" ciphertextBytes="+str(ciphertext_size)+" ciphertextSHA256="+ciphertext_sha+" cryptoVerified=false runtimeAdmission=false targetExecuted=false releaseAcceptance=false",flush=True)
if __name__=="__main__":
    try:main()
    except BaseException:
        if ACTIVE or CUSTODY_UNKNOWN:unknown()
        release()
        print("HUB_MLZ_HANDOFF_REFUSED phase="+PHASE,flush=True)
        raise SystemExit(1)
