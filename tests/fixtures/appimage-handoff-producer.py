# Diagnostic-only AppImage handoff producer, direct exact frozen overlay.
import base64, hashlib, json, os, re, secrets, select, stat, subprocess, sys, tarfile, time
from pathlib import Path
class Refused(Exception): pass
def need(ok,code):
    if not ok: raise Refused(code)
MAX_PAYLOAD=512*1024**2
MAX_DER=MAX_PAYLOAD+8*1024**2
APP="Diagnostic-Hub-linux-x64.AppImage"
SIDE=APP+".sha256"
BUILD="linux-build-info.json"
STATIC="static-selection.json"
SOURCE="private-source.json"
TREE="source-tree.raw"
MANIFEST="handoff-manifest.json"
BUNDLE="attestation.bundle.json"
CIPHER="hub-appimage-handoff.cms"
REPO="brucerry/embedded-linux-diagnostic-hub"
RID="1405501450"
FROZEN="25940ec4a53b9fc16b681b75ffb31ee156298476"
FTREE="4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
REF="refs/heads/ci/v060-appimage-attested-handoff-20261224"
WORKFLOW=".github/workflows/v060-appimage-attested-handoff.yml"
CERT="tests/fixtures/appimage-handoff-recipient.pem"
CERT_SHA="1a1dd60b70522f7a81e432a0ce5fa688c68aa94390ec9e284f6a2bcf2452c4ae"
CERT_SIZE=1521
OID=re.compile(r"[a-f0-9]{40}")
HASH=re.compile(r"[a-f0-9]{64}")
FILES=((APP,MAX_PAYLOAD),(SIDE,1024),(BUILD,65536),(STATIC,65536),(SOURCE,65536),(TREE,4*1024**2))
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

def closed(v,keys):
    need(type(v) is dict and set(v)==set(keys),"shape");return v
def pairs(items):
    obj={}
    for k,v in items:
        need(k not in obj,"duplicate-json-key");obj[k]=v
    return obj
def parse(raw):
    return json.loads(raw.decode("utf-8","strict"),object_pairs_hook=pairs,
                      parse_constant=lambda v: (_ for _ in ()).throw(Refused("json-constant")))
def compact(v): return json.dumps(v,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode("ascii")+b"\n"
def stamp(st): return (st.st_dev,st.st_ino,st.st_uid,st.st_mode,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
def owned_dir(p):
    st=p.lstat();need(p.is_absolute() and p.resolve(strict=True)==p and stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700,"owned-directory")
    return st.st_dev,st.st_ino
def read_pin(p,cap,small=False):
    st=p.lstat()
    need(p.is_absolute() and p.resolve(strict=True)==p and stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and 0<st.st_size<=cap and not st.st_mode&0o022,"named-file")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        need(stamp(os.fstat(fd))==stamp(st),"file-identity")
        h=hashlib.sha256();raw=bytearray();at=0
        while at<st.st_size:
            b=os.pread(fd,min(1048576,st.st_size-at),at);need(b,"file-read");h.update(b);at+=len(b)
            if small:raw.extend(b)
        need(os.pread(fd,1,at)==b"" and stamp(os.fstat(fd))==stamp(p.lstat())==stamp(st),"file-changed")
        return {"name":p.name,"bytes":at,"sha256":h.hexdigest()},bytes(raw)
    finally:os.close(fd)
def create(p,raw):
    with p.open("xb") as f:
        need(f.write(raw)==len(raw),"exclusive-write");f.flush();os.fsync(f.fileno())
    os.chmod(p,0o400)
def copy(p,dst,cap):
    before,_=read_pin(p,cap)
    s=p.lstat();fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        need(stamp(os.fstat(fd))==stamp(s),"copy-source")
        with dst.open("xb") as f:
            at=0
            while at<s.st_size:
                b=os.pread(fd,min(1048576,s.st_size-at),at);need(b and f.write(b)==len(b),"copy-write");at+=len(b)
            need(os.pread(fd,1,at)==b"" and stamp(os.fstat(fd))==stamp(p.lstat())==stamp(s),"copy-source")
            f.flush();os.fsync(f.fileno())
    finally:os.close(fd)
    os.chmod(dst,0o400)
    out,_=read_pin(dst,cap)
    need(out=={**before,"name":dst.name} and read_pin(p,cap)[0]==before,"copy-readback")
def run(args,cap=4*1024**2,limit=30):
    deadline=time.monotonic()+limit
    child=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,close_fds=True,
        env={"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","HOME":os.environ["HUB_HANDOFF_ROOT"]})
    out,err=child.stdout.fileno(),child.stderr.fileno();buf={out:bytearray(),err:bytearray()};alive=set(buf)
    while alive:
        left=deadline-time.monotonic();need(left>0,"command-deadline")
        ready,_,_=select.select(list(alive),[],[],left);need(ready,"command-deadline")
        for fd in ready:
            lim=cap if fd==out else 65536
            b=os.read(fd,min(4096,lim+1-len(buf[fd])))
            if not b:alive.remove(fd)
            else:buf[fd].extend(b);need(len(buf[fd])<=lim,"command-output-bound")
    left=deadline-time.monotonic();need(left>0,"command-deadline")
    code=child.wait(timeout=left);child.stdout.close();child.stderr.close()
    need(time.monotonic()<deadline and code==0 and not buf[err] and child.stdout.closed and child.stderr.closed,"command-result")
    return bytes(buf[out])
def git(*args):return run(["/usr/bin/git",*args])
def context():
    e=os.environ
    need(os.getuid()!=0 and os.getuid()==os.geteuid() and e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==RID and e.get("GITHUB_REF")==REF and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_JOB")=="linux","context")
    sha=e.get("GITHUB_SHA","");runid=e.get("GITHUB_RUN_ID","")
    need(OID.fullmatch(sha) and re.fullmatch(r"[1-9][0-9]{0,31}",runid) and e.get("GITHUB_WORKFLOW_SHA")==sha,"context")
    ep=Path(e["GITHUB_EVENT_PATH"])
    with ep.open("rb") as f: raw=f.read(2*1024**2+1)
    need(0<len(raw)<=2*1024**2,"event-bound")
    ev=parse(raw);need(ev["created"] is True and ev["deleted"] is False and ev["before"]=="0"*40 and ev["after"]==sha and ev["ref"]==REF and type(ev["repository"]["id"]) is int and str(ev["repository"]["id"])==RID,"event")
    work=Path.cwd();need(work==Path(e["GITHUB_WORKSPACE"]).resolve(strict=True),"workspace")
    need(git("rev-parse","HEAD")==sha.encode()+b"\n" and git("rev-list","--parents","-n","1","HEAD")==sha.encode()+b" "+FROZEN.encode()+b"\n" and git("rev-parse","HEAD^^{tree}")==FTREE.encode()+b"\n" and not git("status","--porcelain","--untracked-files=no"),"source")
    tree=git("rev-parse","HEAD^{tree}").decode("ascii").strip();need(OID.fullmatch(tree),"tree")
    temp=Path(e["RUNNER_TEMP"]).resolve(strict=True);root=Path(e["HUB_HANDOFF_ROOT"])
    need(root.parent==temp and re.fullmatch(r"hub-appimage-handoff\.[A-Za-z0-9]{8}",root.name),"stage-root")
    owned_dir(root)
    return sha,tree,runid,root,work,temp
def source():
    sha,tree,runid,root,work,temp=context()
    need(not list(root.iterdir()),"fresh-stage")
    cert_pin,cert=read_pin(work/CERT,16384,True)
    need(cert_pin["bytes"]==CERT_SIZE and cert_pin["sha256"]==CERT_SHA,"recipient-pin")
    cert_rid(cert)
    # Stock producer crypto must be ordinary, root-owned, non-world/group-writable.
    for p in (Path("/usr"),Path("/usr/bin"),Path("/usr/bin/openssl")):
        s=p.lstat();need(p.resolve(strict=True)==p and s.st_uid==0 and not s.st_mode&0o022 and (stat.S_ISREG(s.st_mode) if p.name=="openssl" else stat.S_ISDIR(s.st_mode)),"stock-openssl")
    ver=run(["/usr/bin/openssl","version"],cap=1024);need(re.fullmatch(rb"OpenSSL 3\.[0-9]+\.[0-9]+[^\r\n]*\n",ver)!=None,"stock-openssl-version")
    raw=git("ls-tree","-r","--full-tree","-z","HEAD")
    need(0<len(raw)<=4*1024**2 and raw.endswith(b"\0"),"source-tree")
    create(root/TREE,raw)
    v={"schema":1,"kind":"private-linux-build-source","repository":REPO,"version":"0.6.0","commit":sha,"tree":tree,"sourceManifestSHA256":hashlib.sha256(raw).hexdigest(),"buildId":secrets.token_hex(16)}
    create(root/SOURCE,compact(v))
def selection(root,sha,tree,runid):
    pins=[read_pin(root/name,cap)[0] for name,cap in FILES]
    rows={x["name"]:x for x in pins}
    _,raw=read_pin(root/TREE,4*1024**2,True);need(raw==git("ls-tree","-r","--full-tree","-z","HEAD"),"source-tree")
    sr,raw=read_pin(root/SOURCE,65536,True);v=parse(raw)
    closed(v,["schema","kind","repository","version","commit","tree","sourceManifestSHA256","buildId"])
    need(compact(v)==raw and (v["schema"],v["kind"],v["repository"],v["version"],v["commit"],v["tree"],v["sourceManifestSHA256"])==(1,"private-linux-build-source",REPO,"0.6.0",sha,tree,rows[TREE]["sha256"]) and re.fullmatch(r"[a-f0-9]{32}",v["buildId"]),"source-record")
    _,raw=read_pin(root/SIDE,1024,True);need(raw==(rows[APP]["sha256"]+"  "+APP+"\n").encode("ascii"),"sidecar")
    _,raw=read_pin(root/BUILD,65536,True);b=parse(raw)
    closed(b,["schema","kind","version","commit","platform","arch","assets","sourceTree","sourceManifestSHA256","buildId","sourceRecordSHA256","archiveBytes","validation"])
    need((b["schema"],b["kind"],b["version"],b["commit"],b["platform"],b["arch"],b["sourceTree"],b["sourceManifestSHA256"],b["buildId"],b["sourceRecordSHA256"],b["validation"])==(1,"private-linux-build","0.6.0",sha,"linux","x64",tree,rows[TREE]["sha256"],v["buildId"],sr["sha256"],{"status":"unperformed","resultSHA256":None}),"private-record")
    closed(b["assets"],[APP,"Diagnostic-Hub-linux-x64.tar.gz"]);need(b["assets"][APP]==rows[APP]["sha256"] and HASH.fullmatch(b["assets"]["Diagnostic-Hub-linux-x64.tar.gz"]) and type(b["archiveBytes"]) is int and 0<b["archiveBytes"]<=2*1024**3,"build-assets")
    _,raw=read_pin(root/STATIC,65536,True);s=parse(raw)
    closed(s,["schemaVersion","kind","version","sourceCommit","sourceTree","runId","runAttempt","archive","members"])
    need((s["schemaVersion"],s["kind"],s["version"],s["sourceCommit"],s["sourceTree"],s["runId"],s["runAttempt"],s["archive"])==(1,"appimage-static-extraction-selection","0.6.0",sha,tree,runid,"1",rows[APP]),"static-selection")
    need(type(s["members"]) is list and len(s["members"])==2,"static-members")
    for item,name in zip(s["members"],["diagnostic-hub","resources/app.asar"]):
        closed(item,["name","bytes","sha256"]);need(item["name"]==name and type(item["bytes"]) is int and 0<item["bytes"]<=512*1024**2 and HASH.fullmatch(item["sha256"]),"static-member")
    need(s["members"][0]["sha256"]!=s["members"][1]["sha256"],"static-members")
    return {"schemaVersion":1,"kind":"hub-appimage-diagnostic-handoff","releaseAcceptance":False,"productVersion":"0.6.0","repository":REPO,"repositoryId":RID,"frozenParent":FROZEN,"frozenTree":FTREE,"sourceCommit":sha,"sourceTree":tree,"sourceRef":REF,"workflowPath":WORKFLOW,"workflowRef":REPO+"/"+WORKFLOW+"@"+REF,"runId":runid,"runAttempt":"1","job":"linux","buildId":v["buildId"],"sourceManifestSHA256":rows[TREE]["sha256"],"files":pins}
def collect():
    sha,tree,runid,root,work,temp=context()
    rawroot=Path(os.environ["HUB_APPIMAGE_RUNTIME_SELECT"]);need(rawroot.parent==temp,"static-root");owned_dir(rawroot)
    need({p.name for p in root.iterdir()}=={SOURCE,TREE},"stage-inventory")
    for name,cap in FILES[:3]:copy(work/"release"/name,root/name,cap)
    copy(rawroot/STATIC,root/STATIC,65536)
    create(root/MANIFEST,compact(selection(root,sha,tree,runid)))
def seal():
    sha,tree,runid,root,work,temp=context()
    need({p.name for p in root.iterdir()}=={*(name for name,_ in FILES),MANIFEST},"stage-inventory")
    mp,mraw=read_pin(root/MANIFEST,65536,True);m=selection(root,sha,tree,runid);need(compact(m)==mraw,"manifest")
    p=Path(os.environ["HUB_ATTEST_BUNDLE"]);need(p.name=="attestation.json" and p.parent.parent==temp and p.resolve(strict=True)==p,"bundle-path")
    copy(p,root/BUNDLE,1024**2)
    bp,raw=read_pin(root/BUNDLE,1024**2,True);j=parse(raw)
    env=j["dsseEnvelope"];need(env["payloadType"]=="application/vnd.in-toto+json" and type(env["signatures"]) is list and len(env["signatures"])==1,"bundle-structure")
    st=parse(base64.b64decode(env["payload"],validate=True))
    need(st["_type"]=="https://in-toto.io/Statement/v1" and st["predicateType"]=="https://slsa.dev/provenance/v1","statement-type")
    expected={APP:m["files"][0]["sha256"],MANIFEST:mp["sha256"]}
    got={}
    need(type(st["subject"]) is list and len(st["subject"])==2,"statement-subject")
    for v in st["subject"]:
        closed(v,["name","digest"]);closed(v["digest"],["sha256"]);need(v["name"] not in got,"duplicate-subject");got[v["name"]]=v["digest"]["sha256"]
    need(got==expected,"statement-subject")
    archive=root/"payload.tar"
    members=(*FILES,(MANIFEST,65536),(BUNDLE,1024**2))
    need(sum(read_pin(root/n,c)[0]["bytes"] for n,c in members)<=MAX_PAYLOAD+6*1024**2,"archive-size")
    with tarfile.open(archive,"x",format=tarfile.USTAR_FORMAT) as t:
        for name,cap in members:
            pin,_=read_pin(root/name,cap)
            info=tarfile.TarInfo(name);info.size=pin["bytes"];info.mode=0o400;info.uid=info.gid=0;info.mtime=0
            with (root/name).open("rb") as f:t.addfile(info,f)
    os.chmod(archive,0o400)
    ap,_=read_pin(archive,MAX_PAYLOAD+8*1024**2)
    with tarfile.open(archive,"r:") as t:
        for name,cap in members:
            item=t.next();pin,_=read_pin(root/name,cap)
            need(item is not None and item.name==name and item.isfile() and item.size==pin["bytes"] and item.mode==0o400 and item.uid==0 and item.gid==0 and item.mtime==0 and not item.pax_headers,"archive-member")
            h=hashlib.sha256();n=0
            with t.extractfile(item) as f:
                while True:
                    b=f.read(1048576)
                    if not b:break
                    n+=len(b);need(n<=pin["bytes"],"archive-read");h.update(b)
            need(n==pin["bytes"] and h.hexdigest()==pin["sha256"],"archive-hash")
        need(t.next() is None,"archive-extra")
    certpin,cert=read_pin(work/CERT,16384,True);need(certpin["sha256"]==CERT_SHA and certpin["bytes"]==CERT_SIZE,"recipient-pin")
    rid=cert_rid(cert)
    for tool in (Path("/usr"),Path("/usr/bin"),Path("/usr/bin/openssl")):
        st=tool.lstat();need(tool.resolve(strict=True)==tool and st.st_uid==0 and not st.st_mode&0o022 and (stat.S_ISREG(st.st_mode) if tool.name=="openssl" else stat.S_ISDIR(st.st_mode)),"stock-openssl")
    openssl_stamp=stamp(Path("/usr/bin/openssl").lstat())
    cipher=root/CIPHER;need(not cipher.exists() and not cipher.is_symlink(),"cipher-fresh")
    need(run(["/usr/bin/openssl","cms","-encrypt","-binary","-outform","DER","-aes-256-gcm","-in",str(archive),"-out",str(cipher),"-recip",str(work/CERT),"-keyopt","rsa_padding_mode:oaep","-keyopt","rsa_oaep_md:sha256","-keyopt","rsa_mgf1_md:sha256"],cap=1024,limit=120)==b"","encrypt-output")
    os.chmod(cipher,0o400)
    pin,_=read_pin(cipher,MAX_DER)
    fd=os.open(cipher,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        begin=os.fstat(fd);need(stamp(begin)==stamp(cipher.lstat()) and begin.st_size==pin["bytes"],"cipher-id")
        envelope(fd,begin.st_size,ap["bytes"],rid)
        need(stamp(os.fstat(fd))==stamp(cipher.lstat())==stamp(begin),"cipher-id")
    finally:os.close(fd)
    need(stamp(Path("/usr/bin/openssl").lstat())==openssl_stamp and read_pin(cipher,MAX_DER)[0]==pin and read_pin(archive,MAX_DER)[0]==ap and read_pin(work/CERT,16384)[0]==certpin and compact(selection(root,sha,tree,runid))==mraw and read_pin(root/MANIFEST,65536)[0]==mp and read_pin(root/BUNDLE,1024**2)[0]==bp and read_pin(p,1024**2)[0]=={**bp,"name":p.name},"final-readback")
    need({p.name for p in root.iterdir()}=={*(n for n,_ in members),archive.name,CIPHER},"final-inventory")
    print("HUB_APPIMAGE_HANDOFF_ENCRYPTED releaseAcceptance=false",flush=True)
if __name__=="__main__":
    os.umask(0o077)
    phase=sys.argv[1] if len(sys.argv)==2 else "unknown"
    try:
        need(type(CERT_SIZE) is int and 0<CERT_SIZE<=16384 and HASH.fullmatch(CERT_SHA)!=None,"recipient-pin")
        need(phase in ("source","collect","seal"),"phase")
        {"source":source,"collect":collect,"seal":seal}[phase]()
    except BaseException:
        print("HUB_APPIMAGE_HANDOFF_REFUSED phase="+(phase if phase in ("source","collect","seal") else "unknown"),flush=True)
        sys.exit(1)
