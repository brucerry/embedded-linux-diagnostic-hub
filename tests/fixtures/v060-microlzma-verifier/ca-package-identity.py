#!/usr/bin/env python3
"""Dormant fixed hosted CA package identity metadata only; no trust or acquisition."""
import hashlib,json,os,re,stat,sys,time
OWNER_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
REF="refs/heads/ci/v060-microlzma-hosted-ca-package-identity-20261227"
TUF_MIN=1798118382
TUF_MAX=1798723182
PY_BYTES=5941800
PY_SHA="badbe6a9bedb0a7c3ac0effa50119a7b55c20437fb921c67f871052f5d6467b9"
END=None
PHASE="authorization"
ROLE="authorization"
DETAIL="guard"
SIZE_MATCH=None
HASH_MATCH=None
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
    try:print("HUB_MLZ_HOSTED_CA_PACKAGE_CUSTODY_UNKNOWN",flush=True)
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
    global DETAIL
    DETAIL="dir-lexical";remain();need(path.startswith("/") and (path=="/" or all(x not in ("",".","..") for x in path[1:].split("/"))))
    if parent is None:need(path=="/");leaf="/";pfd=None
    else:check_dir(parent);DETAIL="dir-parent";need(os.path.dirname(path)==parent[0]);leaf=os.path.basename(path);pfd=parent[1]
    DETAIL="dir-lstat";st=os.stat(leaf,dir_fd=pfd,follow_symlinks=False)
    DETAIL="dir-type";need(stat.S_ISDIR(st.st_mode))
    DETAIL="dir-owner";need(st.st_uid==owner)
    DETAIL="dir-mode";need(not st.st_mode&0o022)
    if protected:
        DETAIL="dir-root-gid";need(owner==st.st_gid==0)
        DETAIL="dir-no-write";need(not os.access(leaf,os.W_OK,dir_fd=pfd,effective_ids=True,follow_symlinks=False))
    DETAIL="dir-open";f=known_open(leaf,os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW,pfd);HELD.append(f)
    v=(path,f,dirstamp(st),parent);check_dir(v);return v
def check_dir(v):
    global DETAIL
    DETAIL="dir-check";remain();path,fd,ident,p=v
    if p is None:need(path=="/");leaf="/";pfd=None
    else:check_dir(p);leaf=os.path.basename(path);pfd=p[1]
    DETAIL="dir-identity";need(dirstamp(os.fstat(fd))==dirstamp(os.stat(leaf,dir_fd=pfd,follow_symlinks=False))==ident)
    DETAIL="dir-acl";need(clean(fd))
def set_role(role):
    global ROLE,DETAIL,SIZE_MATCH,HASH_MATCH
    ROLE=role;DETAIL="role-start";SIZE_MATCH=None;HASH_MATCH=None
def protected_path(path,root):
    v=root
    for leaf in path[1:].split("/"):v=hold_dir(v[0].rstrip("/")+"/"+leaf,0,True,v)
    return v
def hold_blob(parent,name,owner,n,sha,git=None):
    global DETAIL,SIZE_MATCH,HASH_MATCH
    remain();check_dir(parent);DETAIL="file-lstat";a=os.stat(name,dir_fd=parent[1],follow_symlinks=False)
    DETAIL="file-type";need(stat.S_ISREG(a.st_mode))
    DETAIL="file-owner";need(a.st_uid==owner)
    DETAIL="file-mode";need(not a.st_mode&0o7022)
    DETAIL="file-links";need(a.st_nlink==1)
    DETAIL="file-size";SIZE_MATCH=a.st_size==n;need(SIZE_MATCH)
    DETAIL="file-open";f=known_open(name,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK,parent[1]);HELD.append(f);v=(parent,name,f,stamp(a),sha,git);read_blob(v);return v
def read_blob(v):
    global DETAIL,HASH_MATCH
    parent,name,f,ident,sha,git=v;check_dir(parent)
    DETAIL="file-identity";need(stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=parent[1],follow_symlinks=False))==ident)
    DETAIL="file-acl";need(clean(f))
    DETAIL="file-read";n=ident[6];raw=bytearray()
    while len(raw)<n:
        remain();b=os.pread(f,min(65536,n-len(raw)),len(raw));need(b);raw.extend(b)
    DETAIL="file-eof";need(os.pread(f,1,n)==b"")
    DETAIL="file-sha";HASH_MATCH=hashlib.sha256(raw).hexdigest()==sha;need(HASH_MATCH)
    if git is not None:DETAIL="file-git";need(hashlib.sha1(("blob %d\0"%n).encode()+raw,usedforsecurity=False).hexdigest()==git)
    DETAIL="file-final-identity";need(stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=parent[1],follow_symlinks=False))==ident)
    DETAIL="file-final-acl";need(clean(f));return bytes(raw)
# Exact fixed public package fields, no arbitrary package/state output. The
# status database does not cryptographically prove package origin or pocket.
TARGETS=("ca-certificates","ubuntu-keyring")
STATUS_CAP=16*1024*1024
RESULT=None
def hold_metadata(parent,name,cap):
    global DETAIL
    check_dir(parent);remain();DETAIL="metadata-lstat";a=os.stat(name,dir_fd=parent[1],follow_symlinks=False)
    need(stat.S_ISREG(a.st_mode) and a.st_uid==a.st_gid==0 and a.st_nlink==1 and not a.st_mode&0o7022 and 0<a.st_size<=cap)
    DETAIL="metadata-open";f=known_open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,parent[1]);HELD.append(f)
    v=(parent,name,f,stamp(a));check_metadata(v);return v
def check_metadata(v):
    global DETAIL
    parent,name,f,identity=v;remain();check_dir(parent);DETAIL="metadata-identity";need(stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=parent[1],follow_symlinks=False))==identity)
    DETAIL="metadata-protected";need(clean(f) and not os.access(name,os.W_OK,dir_fd=parent[1],effective_ids=True,follow_symlinks=False))
def read_status(v):
    global DETAIL
    check_metadata(v);f=v[2];n=v[3][6];raw=bytearray();DETAIL="status-read"
    while len(raw)<n:
        remain();r=os.pread(f,min(65536,n-len(raw)),len(raw));need(r);raw.extend(r)
    need(os.pread(f,1,n)==b"");check_metadata(v);return bytes(raw)
def parse_status(raw):
    global DETAIL
    DETAIL="status-grammar";remain();need(0<len(raw)<=STATUS_CAP and raw.endswith(b"\n") and b"\0" not in raw and b"\r" not in raw)
    records=raw.split(b"\n\n");need(len(records)<=25000)
    result={}
    for stanza in records:
        remain()
        if not stanza:continue
        lines=stanza.split(b"\n");need(len(lines)<=4096 and all(len(l)<=131072 for l in lines))
        # dpkg status control files have Package as the first field. Fail on
        # ambiguous target names; do not emit unrelated identities or content.
        need(lines[0].startswith(b"Package: "))
        name=lines[0][len(b"Package: "):]
        need(re.fullmatch(rb"[a-z0-9][a-z0-9+.-]{0,127}",name) is not None)
        if name not in tuple(x.encode() for x in TARGETS):
            need(not any(re.fullmatch(rb"(?i:package):[ \t]*(?:ca-certificates|ubuntu-keyring)",l) for l in lines[1:]));continue
        key=name.decode("ascii");need(key not in result);fields={};last=None
        for number,l in enumerate(lines):
            if not l:need(number==len(lines)-1);continue
            if l.startswith((b" ",b"\t")):
                need(last is not None and last not in (b"package",b"status",b"architecture",b"version",b"source"));continue
            need(b":" in l);f,val=l.split(b":",1)
            need(re.fullmatch(rb"[A-Za-z0-9-]{1,64}",f) is not None)
            f=f.lower();need(f not in fields and (not val or val.startswith(b" ")))
            fields[f]=val[1:] if val else b"";last=f
        need(fields.get(b"package")==name and fields.get(b"status")==b"install ok installed" and fields.get(b"architecture")==b"all")
        ver=fields.get(b"version",b"");need(re.fullmatch(rb"[0-9][A-Za-z0-9.+:~\-]{0,127}",ver) is not None)
        source=fields.get(b"source",name);sm=re.fullmatch(re.escape(name)+rb"(?: \(([0-9][A-Za-z0-9.+:~\-]{0,127})\))?",source);need(sm is not None)
        result[key]={"package":key,"version":ver.decode("ascii"),"architecture":"all","source":key,"sourceVersion":sm.group(1).decode("ascii") if sm.group(1) else None,"status":"installed","pocket":"not-proved"}
    need(set(result)==set(TARGETS));return [result[x] for x in TARGETS]
def receipt(outcome,category):
    print("HUB_MLZ_HOSTED_CA_PACKAGE_IDENTITY "+json.dumps({"outcome":outcome,"role":ROLE,"detail":DETAIL,"class":category,"packages":RESULT,"keyringProtectedMetadataObserved":RESULT is not None,"pocketProved":False,"archiveSignatureProved":False,"caBytesRead":False,"keyringBytesRead":False,"localRootsRead":False,"trustAdmission":False,"networkAttempted":False,"ghExecuted":False,"releaseAcceptance":False},sort_keys=True,separators=(",",":")),flush=True)
def main():
    global END,PHASE,DETAIL,RESULT
    need(OWNER_APPROVED is True and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid() and sys.version_info[:2]==(3,10) and sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode and sys.executable=="/usr/bin/python3.10")
    need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("RUNNER_OS")=="Linux")
    need(not any(k.startswith(("LD_","SSL_CERT_","GH_TOKEN","GITHUB_TOKEN","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY")) for k in os.environ))
    END=time.monotonic()+120;need(TUF_MIN<=time.time()<TUF_MAX);PHASE="fixed-package-identity"
    set_role("root");root=hold_dir("/",0,True)
    set_role("python-parent");py_dir=protected_path("/usr/bin",root)
    set_role("python");py=hold_blob(py_dir,"python3.10",0,PY_BYTES,PY_SHA)
    DETAIL="python-no-write";need(not os.access("python3.10",os.W_OK,dir_fd=py_dir[1],effective_ids=True,follow_symlinks=False))
    DETAIL="python-exe-stamp";need(stamp(os.stat("/proc/self/exe"))==py[3])
    set_role("status-parent");status_dir=protected_path("/var/lib/dpkg",root)
    set_role("status");status=hold_metadata(status_dir,"status",STATUS_CAP)
    data=read_status(status);candidate=parse_status(data)
    set_role("keyring-parent");key_dir=protected_path("/usr/share/keyrings",root)
    set_role("keyring-metadata");key=hold_metadata(key_dir,"ubuntu-archive-keyring.gpg",1024*1024)
    # Observe fixed known file metadata only; not a key fingerprint or package membership proof.
    set_role("final-readback");need(read_status(status)==data);check_metadata(key);check_metadata(status)
    DETAIL="python-final-readback";read_blob(py);need(stamp(os.stat("/proc/self/exe"))==py[3] and not os.access("python3.10",os.W_OK,dir_fd=py_dir[1],effective_ids=True,follow_symlinks=False))
    DETAIL="ordinary-close";close_all();remain();RESULT=candidate;receipt("classified","guard")
if __name__=="__main__":
    try:main()
    except BaseException as e:
        category="guard" if isinstance(e,Refused) else "io" if isinstance(e,OSError) else "other"
        close_all();receipt("refused",category);raise SystemExit(1)
