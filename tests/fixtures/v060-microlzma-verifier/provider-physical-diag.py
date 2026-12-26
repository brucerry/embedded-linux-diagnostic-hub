#!/usr/bin/env python3
"""Dormant hosted read-only physical-source predicate diagnostic, no acquisition."""
import hashlib,json,os,re,stat,sys,time
OWNER_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
REF="refs/heads/ci/v060-microlzma-hosted-provider-physical-source-20261227"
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
    try:print("HUB_MLZ_HOSTED_PROVIDER_PHYSICAL_CUSTODY_UNKNOWN",flush=True)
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
def source_dir(root,ws):
    global DETAIL
    set_role("workspace");DETAIL="workspace-literal";need(ws=="/home/runner/work/embedded-linux-diagnostic-hub/embedded-linux-diagnostic-hub")
    set_role("home");v=hold_dir("/home",0,True,root)
    for leaf,role in zip(ws[len("/home/"):].split("/"),("runner-home","runner-work","repo-parent","repo-checkout")):
        set_role(role);v=hold_dir(v[0]+"/"+leaf,os.getuid(),False,v)
    for leaf,role in zip(("tests","fixtures","v060-microlzma-verifier"),("tests-dir","fixtures-dir","verifier-dir")):
        set_role(role);v=hold_dir(v[0]+"/"+leaf,os.getuid(),False,v)
    return v
def receipt(outcome,category):
    def finite(v):return "not-observed" if v is None else "true" if v is True else "false"
    print("HUB_MLZ_HOSTED_PROVIDER_PHYSICAL_DIAGNOSTIC outcome="+outcome+" role="+ROLE+" detail="+DETAIL+" class="+category+" sizeMatch="+finite(SIZE_MATCH)+" hashMatch="+finite(HASH_MATCH)+" networkAttempted=false ghExecuted=false releaseAcceptance=false",flush=True)
def main():
    global END,PHASE,DETAIL
    need(OWNER_APPROVED is True and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid() and sys.version_info[:2]==(3,10) and sys.flags.isolated and sys.flags.no_site and sys.dont_write_bytecode and sys.executable=="/usr/bin/python3.10")
    need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("RUNNER_OS")=="Linux")
    need(not any(k.startswith(("LD_","SSL_CERT_","GH_TOKEN","GITHUB_TOKEN","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY")) for k in os.environ))
    END=time.monotonic()+120;need(TUF_MIN<=time.time()<TUF_MAX);PHASE="physical-source"
    set_role("root");root=hold_dir("/",0,True);src=source_dir(root,os.environ["GITHUB_WORKSPACE"])
    set_role("parser");p=hold_blob(src,os.path.basename(PARSER),os.getuid(),PARSER_BYTES,PARSER_SHA,PARSER_GIT)
    set_role("trusted-root");r=hold_blob(src,os.path.basename(ROOT),os.getuid(),ROOT_BYTES,ROOT_SHA,ROOT_GIT)
    set_role("python-parent");py_dir=protected_path("/usr/bin",root)
    set_role("python");py=hold_blob(py_dir,"python3.10",0,PY_BYTES,PY_SHA)
    DETAIL="python-no-write";need(not os.access("python3.10",os.W_OK,dir_fd=py_dir[1],effective_ids=True,follow_symlinks=False))
    DETAIL="python-exe-stamp";need(stamp(os.stat("/proc/self/exe"))==py[3])
    set_role("ca-parent");ca_dir=protected_path("/etc/ssl/certs",root)
    set_role("ca");ca=hold_blob(ca_dir,os.path.basename(CA),0,CA_BYTES,CA_SHA)
    DETAIL="ca-no-write";need(not os.access(os.path.basename(CA),os.W_OK,dir_fd=ca_dir[1],effective_ids=True,follow_symlinks=False))
    # Even a successful physical predicate diagnostic never advances to TLS or acquisition.
    set_role("physical-complete");DETAIL="ordinary-close";close_all();remain();receipt("all-physical-predicates","guard")
if __name__=="__main__":
    try:main()
    except BaseException as e:
        category="guard" if isinstance(e,Refused) else "io" if isinstance(e,OSError) else "other"
        close_all();receipt("refused",category);raise SystemExit(1)
