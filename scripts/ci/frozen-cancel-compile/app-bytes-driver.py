"""Hosted idle until dispatch: private compiler bytes only, no stock app execution or uploads."""
import base64
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
import tarfile
import tempfile
import types
from contextlib import ExitStack, contextmanager
from pathlib import Path

TREE = "e5a65b154e2b1aeab36a4fd8c4dad3a62dda9086"
LOCK = "8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d"
MODED = os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC | os.O_NOFOLLOW
MODEF = os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW | os.O_NONBLOCK
CPU_PACKAGE="node_modules/cpu-features"
CPU_VERSION="0.0.10"
CPU_SRI="sha512-9IkYqtX3YHPCzoVg1Py+o9057a3i0fp7S530UWokCSaFVTc7CwXPRiOjRjBQQ18ZCNafx78YfnG+HALxtVmOGA=="
CPU_RAW_IGNORE="mscdex-cpu-features-c6f574c/deps/cpu_features/.gitignore"
CPU_IGNORE="deps/cpu_features/.gitignore"
CPU_INSTALLED_IGNORE="deps/cpu_features/.npmignore"
CPU_IGNORE_SHA256="a07509e963dc26bb611bb420fbfbdcc3c70a46ab1f0eda79aa769cb03622fbd7"
CPU_IGNORE_BYTES=199
TOOLCHAIN_CHECKS=("lock","cache","archive","body","layout")
PKG = r"(?:@[A-Za-z0-9_.-]+/)?[A-Za-z0-9_.-]+"
NAME = re.compile(r"node_modules/"+PKG+r"(?:/node_modules/"+PKG+r")*")
SRI = re.compile(r"sha512-[A-Za-z0-9+/]{86}==",re.ASCII)
PROCESS_PHASE={
    "version":("node-version-spawn","node-version-wait","node-version-exit"),
    "npm":("npm-ci-spawn","npm-ci-wait","npm-ci-exit"),
}
PHASES={"guard","source","node-version-open","node-version-close","node-version-read",
        "node-version-value","npm-ci-drain","npm-config-open","npm-config-precheck","npm-config-readback",
        "toolchain-source","toolchain-ssh","toolchain-post-source","toolchain-post-ssh",
        "bootstrap","compiler","spool","closed-app",
        *[scope+"-"+p for scope in ("toolchain","toolchain-post") for p in TOOLCHAIN_CHECKS],
        *[p for triple in PROCESS_PHASE.values() for p in triple]}
PHASE="guard"

def require(ok):
    if not ok:
        raise ValueError("refused")

def phase(p):
    global PHASE
    require(p in PHASES)
    PHASE=p

def blob(b):
    return hashlib.sha1(b"blob "+str(len(b)).encode("ascii")+b"\x00"+b).hexdigest()

def read_body(path,maximum,*,with_stamp=False):
    require(path.resolve(strict=True)==path)
    fd=os.open(path,MODEF)
    try:
        a=os.fstat(fd)
        require(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid()!=0 and a.st_nlink==1 and
                not a.st_mode & 0o7022 and 0 <= a.st_size <= maximum)
        with os.fdopen(os.dup(fd),"rb") as f:
            b=f.read(maximum+1)
        z=os.stat(path,follow_symlinks=False)
        require(len(b)==a.st_size and stamp(z)==stamp(a)==stamp(os.fstat(fd)))
        return (b,stamp(a)) if with_stamp else b
    finally:
        os.close(fd)

def stamp(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)

def load_exact(path,git,sha256,module):
    d=read_body(path,512*1024)
    require(blob(d)==git and hashlib.sha256(d).hexdigest()==sha256 and module not in sys.modules)
    obj=types.ModuleType(module)
    obj.__file__=str(path)
    sys.modules[module]=obj
    exec(compile(d,"<exact-private-source>","exec",dont_inherit=True),obj.__dict__)
    return obj

# npm 11.19.1 ordinary display has a literal heading, level, title and then error code.
# Text is never authoritative, even when a single approved shape is present.
NPM_PREFIX=b"npm error code "
NPM_CODE=re.compile(rb"[A-Z][A-Z0-9_]{0,47}")
NPM_SCAN=64*1024
NPM_CHUNK=4096
NPM_FAMILIES={
    b"EUSAGE":"usage-or-lock", b"ELOCKVERIFY":"usage-or-lock", b"ECIGLOBAL":"usage-or-lock",
    b"ERESOLVE":"dependency-resolution", b"EOVERRIDE":"dependency-resolution",
    b"ETARGET":"dependency-target", b"ENOVERSIONS":"dependency-target", b"ENOTCACHED":"cache",
    b"EBADPLATFORM":"platform-or-engine", b"EBADENGINE":"platform-or-engine",
    b"EINTEGRITY":"integrity-or-archive", b"TAR_BAD_ARCHIVE":"integrity-or-archive",
    b"TAR_ENTRY_INVALID":"integrity-or-archive", b"Z_DATA_ERROR":"integrity-or-archive",
    b"E401":"http-denied", b"E403":"http-denied", b"E407":"http-denied",
    b"E404":"http-not-found", b"E429":"http-rate-limit",
    b"E500":"http-upstream", b"E502":"http-upstream", b"E503":"http-upstream", b"E504":"http-upstream",
    b"EAI_AGAIN":"transport", b"ENOTFOUND":"transport", b"ECONNREFUSED":"transport",
    b"ECONNRESET":"transport", b"ETIMEDOUT":"transport", b"ESOCKETTIMEDOUT":"transport",
    b"ERR_SOCKET_TIMEOUT":"transport", b"EHOSTUNREACH":"transport", b"ENETUNREACH":"transport",
    b"CERT_HAS_EXPIRED":"tls", b"SELF_SIGNED_CERT_IN_CHAIN":"tls",
    b"DEPTH_ZERO_SELF_SIGNED_CERT":"tls", b"ERR_TLS_CERT_ALTNAME_INVALID":"tls",
    b"UNABLE_TO_VERIFY_LEAF_SIGNATURE":"tls", b"UNABLE_TO_GET_ISSUER_CERT_LOCALLY":"tls",
    b"EACCES":"filesystem-permission", b"EPERM":"filesystem-permission", b"EROFS":"filesystem-permission",
    b"ENOSPC":"storage", b"EDQUOT":"storage", b"ENOMEM":"resource", b"EMFILE":"resource", b"ENFILE":"resource",
    b"ENOENT":"filesystem-path", b"ENOTDIR":"filesystem-path", b"EISDIR":"filesystem-path",
    b"EEXIST":"filesystem-path", b"ENOTEMPTY":"filesystem-path", b"EBUSY":"filesystem-path",
}
NPM_RESULTS=frozenset(NPM_FAMILIES.values()) | {
    "no-code","unknown-code","multiple-codes","malformed-code","output-bound","projection-unconfirmed","signaled",
}

class NpmCiFailure(ValueError):
    def __init__(self,result):
        require(result in NPM_RESULTS)
        self.result=result

class NpmCodeProjection:
    def __init__(self):
        self.seen=0
        self.over=False
        self.matches=0
        self.bad=False
        self.kind=None
        self.token=bytearray()
        self.pos=0
        self.skip=False

    def end_line(self,settled):
        if self.pos==len(NPM_PREFIX):
            if not settled or self.skip or not NPM_CODE.fullmatch(self.token):
                self.bad=True
            else:
                self.matches=min(2,self.matches+1)
                self.kind=NPM_FAMILIES.get(bytes(self.token),"unknown-code")
        self.pos=0
        self.skip=False
        self.token.clear()

    def feed(self,chunk):
        if self.over:
            return
        if len(chunk)>NPM_SCAN-self.seen:
            self.over=True
            self.token.clear()
            return
        self.seen+=len(chunk)
        for c in chunk:
            if c==10:
                self.end_line(True)
            elif not self.skip:
                if self.pos<len(NPM_PREFIX):
                    if c==NPM_PREFIX[self.pos]:
                        self.pos+=1
                    else:
                        self.skip=True
                elif len(self.token)<48 and (65<=c<=90 or 48<=c<=57 or c==95):
                    self.token.append(c)
                else:
                    self.skip=True

    def result(self):
        if self.over:
            return "output-bound"
        self.end_line(False)
        if self.matches>1:
            return "multiple-codes"
        if self.bad:
            return "malformed-code"
        return self.kind if self.matches==1 else "no-code"

def drain_npm(stream):
    # Private same-process stream. Never print, retain diagnostic lines or open npm logs.
    # Process at most NPM_SCAN input; after saturation or a parser error, keep draining
    # the exact original pipe without retaining content. Ordinary EOF is necessary.
    projection=NpmCodeProjection()
    while True:
        try:
            chunk=stream.read1(NPM_CHUNK)
        except InterruptedError:
            # Retry the interrupted read only, never the npm command or a request.
            continue
        if not chunk:
            break
        if projection is not None:
            try:
                projection.feed(chunk)
            except Exception:
                projection=None
    stream.close()
    if projection is None:
        return "projection-unconfirmed"
    try:
        return projection.result()
    except Exception:
        return "projection-unconfirmed"

def execute(args,cwd,env,log=None,*,observe=None):
    # No timeout/kill/automatic retry, no untrusted error content. Hosted job bound is separate.
    stages=PROCESS_PHASE[observe] if observe is not None else None
    npm=observe=="npm"
    if stages is not None:
        phase(stages[0])
    child=subprocess.Popen(args,cwd=cwd,env=env,stdin=subprocess.DEVNULL,
                           stdout=log if log is not None else subprocess.DEVNULL,
                           stderr=subprocess.PIPE if npm else subprocess.DEVNULL)
    result=None
    if npm:
        phase("npm-ci-drain")
        require(child.stderr is not None)
        result=drain_npm(child.stderr)
    if stages is not None:
        phase(stages[1])
    status=child.wait()
    if status!=0 and stages is not None:
        phase(stages[2])
    if npm and status!=0:
        raise NpmCiFailure("signaled" if status<0 else result)
    require(status==0)

def git(args,cwd,env,size=512*1024):
    child=subprocess.Popen(["/usr/bin/git",*args],cwd=cwd,env=env,stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    require(child.stdout is not None)
    got=bytearray()
    excess=False
    for data in iter(lambda:child.stdout.read(4096),b""):
        if len(got)+len(data)<=size and not excess:
            got.extend(data)
        else:
            excess=True
    child.stdout.close()
    require(child.wait()==0 and not excess)
    return bytes(got)

def valid_package_path(name):
    return type(name) is str and len(name)<=460 and NAME.fullmatch(name) and not any(
        x in (".","..") for x in name.split("/"))

def archive_for(root, expected):
    fmt=expected.get("integrity")
    require(type(fmt) is str and SRI.fullmatch(fmt))
    h=base64.b64decode(fmt[7:],validate=True)
    key=h.hex()
    path=root/"npm-cache/_cacache/content-v2/sha512"/key[:2]/key[2:4]/key[4:]
    archive=read_body(path,96*1024*1024)
    require(hashlib.sha512(archive).digest()==h)
    return archive

def verify_bin_alias(root,here,path,physical_pins):
    link=path.lstat()
    require(stat.S_ISLNK(link.st_mode) and link.st_uid==os.getuid() and link.st_nlink==1)
    raw=os.readlink(path)
    require(type(raw) is str and 0<len(raw)<=520 and not raw.startswith("/") and
            "\x00" not in raw and "\\" not in raw)
    parts=raw.split("/")
    require(all(part and part!="." for part in parts) and parts[-1]!="..")
    cur=here
    for i,part in enumerate(parts):
        if part=="..":
            require(cur!=root and cur.is_relative_to(root))
            cur=cur.parent
            continue
        cur=cur/part
        require(cur.is_relative_to(root))
        named=cur.lstat()
        if i+1<len(parts):
            require(stat.S_ISDIR(named.st_mode) and named.st_uid==os.getuid() and
                    not named.st_mode & 0o7022)
        else:
            key=cur.relative_to(root).as_posix()
            require(stat.S_ISREG(named.st_mode) and
                    key in physical_pins and stamp(named)==physical_pins[key])
    require(path.resolve(strict=True)==cur and cur.resolve(strict=True)==cur and
            os.readlink(path)==raw and stamp(path.lstat())==stamp(link) and
            stamp(cur.lstat())==physical_pins[cur.relative_to(root).as_posix()])

def installed_member_name(prefix,record,raw,relative,size,digest):
    # npm24.22 bundled pacote extraction renames one known ordinary ignore file in
    # this exact frozen CPU archive. It neither changes its body bytes nor admits
    # an arbitrary alias, a second member, or a different package.
    if prefix==CPU_PACKAGE:
        require(relative!=CPU_INSTALLED_IGNORE)  # No archive preimage may already occupy the projected leaf.
        if relative==CPU_IGNORE:
            require(record.get("version")==CPU_VERSION and record.get("integrity")==CPU_SRI and
                    raw==CPU_RAW_IGNORE and size==CPU_IGNORE_BYTES and digest.hex()==CPU_IGNORE_SHA256)
            return prefix+"/"+CPU_INSTALLED_IGNORE
    return prefix+"/"+relative

def verify_installed(root,locked,strict_json,scope):
    require(scope in ("toolchain","toolchain-post"))
    phase(scope+"-lock")
    # npm inventory is not trusted to omit installed files: additionally close the physical layout.
    import io
    data,lock_stamp=read_body(root/"node_modules/.package-lock.json",2*1024*1024,with_stamp=True)
    installed=strict_json(data)["packages"]
    require(type(installed) is dict and 7<=len(installed)<=len(locked)<=500 and
        all(valid_package_path(p) and p in locked and type(meta) is dict and all(
            meta.get(f)==locked[p].get(f) for f in ("integrity","resolved","version")) for p,meta in installed.items()))
    required={"esbuild":"0.28.2","@esbuild/linux-x64":"0.28.2","vite":"8.3.2","rolldown":"1.2.12",
              "@rolldown/binding-linux-x64-gnu":"1.2.12","lightningcss":"1.33.0",
              "lightningcss-linux-x64-gnu":"1.33.0"}
    require(all(installed["node_modules/"+p]["version"]==v for p,v in required.items()))
    legal={}  # only name, kind, and witnessed bytes. Does not enable any CLI in .bin.
    physical_pins={"node_modules/.package-lock.json":lock_stamp}
    bindirs=set()
    total,members=0,0
    def dirname(p):
        while p:
            require(legal.get(p,"dir")=="dir")
            legal[p]="dir"
            p=p.rpartition("/")[0]
    def regular(p):
        dirname(p.rpartition("/")[0])
        require(p not in legal)
        legal[p]="file"
    regular("node_modules/.package-lock.json")
    for prefix in sorted(installed):
        dirname(prefix)
        bindirs.add(prefix.rsplit("/node_modules/",1)[0]+"/node_modules/.bin"
                   if "/node_modules/" in prefix else "node_modules/.bin")
        phase(scope+"-cache")
        data=archive_for(root,locked[prefix])
        phase(scope+"-archive")
        per=set()
        common_root=None
        with tarfile.open(fileobj=io.BytesIO(data),mode="r:gz") as tar:
            for member in tar:
                n=member.name
                require(type(n) is str and 0<len(n)<=500 and "\x00" not in n and
                        "\\" not in n and not n.startswith("/") and
                        all(v not in ("",".","..") for v in n.split("/")))
                first,sep,rest=n.partition("/")
                if common_root is None:
                    # npm strips one prefix; Git-produced cache archives may have a distinct
                    # explicit ordinary directory at that level (the exact CPU archive does).
                    require(first=="package" or (not sep and member.isdir() and member.size==0 and
                        re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{0,119}",first)))
                    common_root=first
                require(first==common_root and (bool(sep) or member.isdir()))
                rel=prefix+("/"+rest if sep else "")
                require(rel not in per)
                per.add(rel)
                members+=1
                require(members<=60000)
                if member.isdir():
                    dirname(rel)
                else:
                    require(member.isfile() and sep and not rest.startswith("node_modules/") and
                            0<=member.size<=96*1024*1024)
                    total+=member.size
                    require(total<=1200*1024*1024)
                    with tar.extractfile(member) as stream:
                        expected=hashlib.file_digest(stream,"sha256").digest()
                    installed_rel=installed_member_name(prefix,locked[prefix],n,rest,member.size,expected)
                    regular(installed_rel)  # Reject any collision with a separately named archive member.
                    phase(scope+"-body")
                    body,stable=read_body(root/installed_rel,96*1024*1024,with_stamp=True)
                    require(hashlib.sha256(body).digest()==expected and installed_rel not in physical_pins)
                    physical_pins[installed_rel]=stable
                    phase(scope+"-archive")
        require(prefix+"/package.json" in per)
    phase(scope+"-layout")
    seen=set()
    scan=[root/"node_modules"]
    while scan:
        here=scan.pop()
        rel=here.relative_to(root).as_posix()
        info=here.lstat()
        require(here.resolve()==here and stat.S_ISDIR(info.st_mode) and info.st_uid==os.getuid())
        if rel in bindirs and rel not in legal:
            # npm's unexecuted .bin aliases must be plain symlinks into already checked regular members.
            require(rel not in seen)
            for i,p in enumerate(here.iterdir(),1):
                require(i<=1000)
                verify_bin_alias(root,here,p,physical_pins)
            continue
        require(legal.get(rel)=="dir" and rel not in seen)
        seen.add(rel)
        for i,p in enumerate(here.iterdir(),1):
            require(i<=10000)
            q=p.relative_to(root).as_posix()
            st=p.lstat()
            if stat.S_ISDIR(st.st_mode):
                require(len(scan)<5000)
                scan.append(p)
            else:
                require(q not in seen and legal.get(q)=="file" and stat.S_ISREG(st.st_mode) and
                        st.st_nlink==1 and st.st_uid==os.getuid() and
                        q in physical_pins and stamp(st)==physical_pins[q])
                seen.add(q)
    require(seen==set(legal) and set(physical_pins)=={k for k,v in legal.items() if v=="file"})

@contextmanager
def isolated_empty_npm_configs(outer):
    # npm 11.19.1 refuses to load one config source string under two locations.
    # These are distinct, exclusively created private regular files, not shared /dev/null aliases.
    with ExitStack() as close:
        parent=os.open(outer,MODED)
        close.callback(os.close,parent)
        folder=os.fstat(parent)
        def parent_id(row):
            return (row.st_dev,row.st_ino,row.st_uid,row.st_mode)
        require(outer.resolve(strict=True)==outer and stat.S_ISDIR(folder.st_mode) and
                stat.S_IMODE(folder.st_mode)==0o700 and folder.st_uid==os.getuid()==os.geteuid()!=0)
        config={}
        owned={}
        for key,name in (("NPM_CONFIG_USERCONFIG","npm-user.rc"),("NPM_CONFIG_GLOBALCONFIG","npm-global.rc")):
            path=outer/name
            created=os.open(name,os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW |
                            os.O_CLOEXEC | os.O_NONBLOCK,0o600,dir_fd=parent)
            try:
                before=os.fstat(created)
                require(created>2 and stat.S_ISREG(before.st_mode) and stat.S_IMODE(before.st_mode)==0o600 and
                        before.st_uid==folder.st_uid and before.st_dev==folder.st_dev and before.st_ino>0 and
                        before.st_nlink==1 and before.st_size==0 and
                        all((before.st_dev,before.st_ino)!=(p.st_dev,p.st_ino) for _,_,p in owned.values()))
                fd=os.open(name,MODEF,dir_fd=parent)
                close.callback(os.close,fd)
                require(fd>2 and stamp(os.fstat(fd))==stamp(before))
            finally:
                os.close(created)
            owned[name]=(path,fd,before)
            config[key]=str(path)
        def check():
            require(parent_id(os.fstat(parent))==parent_id(os.stat(outer,follow_symlinks=False))==parent_id(folder))
            for name,(path,fd,before) in owned.items():
                require(path.resolve(strict=True)==path and
                        stamp(os.fstat(fd))==stamp(os.stat(name,dir_fd=parent,follow_symlinks=False))==
                        stamp(os.stat(path,follow_symlinks=False))==stamp(before) and
                        os.pread(fd,1,0)==b"" and stamp(os.fstat(fd))==
                        stamp(os.stat(name,dir_fd=parent,follow_symlinks=False))==stamp(before))
        yield config,check

def main(repo, temp, tools):
    require(all(p.is_absolute() and p.resolve()==p for p in (repo,temp,tools)) and
            os.getuid()==os.geteuid()!=0 and sys.platform=="linux" and os.uname().machine=="x86_64")
    os.umask(0o077)
    fx=repo/"scripts/ci/frozen-cancel-compile"
    bridge=load_exact(repo/"scripts/ci/electron4451_linux_existing_bytes.py",
        "88d13afff3710172badf23d4b2745e04083315eb",
        "f50204388faa29c5d6328f0d7a081736535acea89ed1889ec16e6bdb1342105d","frozen_app_bytes_bridge")
    preflight=load_exact(fx/"frozen_cancel_checkout.py",
        "4aa72dbc74950fdc8b3c1a4eedbed704f288c85f",
        "cbfe9cb0ecc9ec402d166567df51af53554556887a2535c1d8b7626d8aad87e4","frozen_app_bytes_source")
    replay=load_exact(fx/"app-bytes-replay.py",
        "3c180507762e82da39952eba98ee40965eb67940",
        "015832838f7ba66f7010fa987272f9e31036eba0dcefc30c0554515d354d7f8c","frozen_app_bytes_replay")
    outer=Path(tempfile.mkdtemp(prefix="hub-a9-unseeded-",dir=temp))
    tool,owner,spool,home,scratch=(outer/n for n in ("tool","app-owner","spool","home","tmp"))
    src=tool/"src-checkout"
    for d in (tool,owner,spool,home,scratch,src): d.mkdir(mode=0o700)
    env={"PATH":str(tools)+":/usr/bin:/bin","HOME":str(home),"TMPDIR":str(scratch),
         "CI":"true","LANG":"C.UTF-8","TZ":"UTC",
         "GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":"/dev/null","GIT_OPTIONAL_LOCKS":"0",
         "GIT_NO_LAZY_FETCH":"1","NPM_CONFIG_REGISTRY":"https://registry.npmjs.org/",
         "NPM_CONFIG_CACHE":str(tool/"npm-cache"),
         "NPM_CONFIG_STRICT_SSL":"true","NPM_CONFIG_FETCH_RETRIES":"0"}
    require(git(["rev-parse","HEAD^1^{tree}"],repo,env).strip()==TREE.encode())
    phase("source")
    args=["ls-tree","-r","-t","-l","-z","--full-tree",TREE]
    listing=preflight.parse_listing(git(args,repo,env))
    require(preflight.tree_hash(listing)==TREE and sum(r.size is not None for r in listing.values())==1356)
    archive=outer/"selected.tar"
    with archive.open("xb") as a:
        execute(["/usr/bin/git","archive","--format=tar",TREE],repo,env,a)
    require(archive.stat().st_size<=32*1024*1024)
    with tarfile.open(archive,"r:") as a:
        members=a.getmembers()
        require(len(members)==len(listing) and all(x.isdir() or x.isfile() for x in members) and
                {x.name.encode() for x in members}==set(listing))
        a.extractall(src,members=members,filter="data")
    with bridge.opened(src,MODED) as srcfd, bridge.opened(owner,MODED) as ownfd, bridge.opened(spool,MODED) as spoolfd:
        def verify_source():
            a=os.fstat(srcfd)
            b=os.stat(src,follow_symlinks=False)
            require(a.st_dev==b.st_dev and a.st_ino==b.st_ino and
                    preflight.verify_tracked_files(srcfd,listing,False)[0]==TREE)
        verify_source()
        package={n:read_body(src/n,1024*1024) for n in ("package.json","package-lock.json")}
        require(hashlib.sha256(package["package-lock.json"]).hexdigest()==LOCK)
        locked=bridge.json_obj(package["package-lock.json"])["packages"]
        require(len(locked)==416 and all(valid_package_path(k) and type(v) is dict and
            isinstance(v.get("resolved"),str) and re.fullmatch(r"https://registry\.npmjs\.org/[^\s?#]+",v["resolved"])
            and isinstance(v.get("integrity"),str) and SRI.fullmatch(v["integrity"])
            for k,v in locked.items() if k))
        for n,b in package.items():
            with (tool/n).open("xb") as f: f.write(b)
        with (tool/"pnpm-workspace.yaml").open("xb") as f: f.write(b"packages: []\n")
        node=tools/"node"
        npm=tools/"npm"  # Official setup-node selected route, no other npm/npmrc.
        phase("npm-config-open")
        with isolated_empty_npm_configs(outer) as (config,check_npm_config):
            env.update(config)
            nodeMarker=outer/"node-version"
            phase("node-version-open")
            with nodeMarker.open("xb") as f:
                execute([str(node),"--version"],tool,env,f,observe="version")
                phase("node-version-close")
            phase("node-version-read")
            version=read_body(nodeMarker,128)
            phase("node-version-value")
            require(version==b"v24.22.0\n")
            phase("npm-config-precheck")
            check_npm_config()
            execute([str(npm),"ci","--include=dev","--include=optional","--ignore-scripts","--no-audit","--no-fund"],
                    tool,env,observe="npm")
            phase("npm-config-readback")
            check_npm_config()
        phase("toolchain-source")
        verify_source()
        require(all(read_body(tool/n,1024*1024)==b for n,b in package.items()))
        verify_installed(tool,locked,bridge.json_obj,"toolchain")
        phase("toolchain-ssh")
        readerSource=src/"scripts/ci/frozen-cancel-compile/app_local_ssh2_runtime.py"
        reviewed=outer/"reviewed"
        reviewed.mkdir(mode=0o700)
        readerPath=reviewed/readerSource.name
        with readerPath.open("xb") as f: f.write(read_body(readerSource,32768))
        cacheParent=tool/"npm-cache"
        with bridge.opened(readerPath.parent,MODED) as rparent, bridge.opened(readerPath,MODEF) as rfd,\
             bridge.opened(cacheParent,MODED) as cparent, bridge.opened(cacheParent/"_cacache",MODED) as cachefd:
            # Source generic checker retained verified paths; cache/materialized copies need plain private parents.
            reader=bridge.Anchored(bridge.Borrow(rparent,readerPath.name,rfd),32768)
            cache=bridge.Anchored(bridge.Borrow(cparent,"_cacache",cachefd),0,True)
            members=bridge.consume_exact_archive_reader(reader,cache,package["package-lock.json"])
            member_snapshot=replay.archive_snapshot(bridge,members)
            phase("bootstrap")
            ins=tool/"compiler-inputs"
            ins.mkdir(mode=0o700)
            suffixes=("source","pins","supplement","main-transform","tap-transform")
            for p in suffixes:
                n=f"memory-product-frozen-native-cancel-{p}.ts"
                with (ins/n).open("xb") as f: f.write(read_body(src/"tests/fixtures"/n,1024*1024))
            for before,after in (("app-bytes-entry.ts","compile-entry.ts"),
                                 ("app-bytes-desktop-compiler.ts","desktop-compiler.ts")):
                with (ins/after).open("xb") as f: f.write(read_body(fx/before,1024*1024))
            esbuild=tool/"node_modules/@esbuild/linux-x64/bin/esbuild"
            bootstrap=tool/"app-byte-compiler.mjs"
            execute([str(esbuild),str(ins/"compile-entry.ts"),"--bundle","--packages=external",
                "--platform=node","--format=esm","--outfile="+str(bootstrap)],tool,env)
            require(0<len(read_body(bootstrap,2*1024*1024))<=2*1024*1024)
            phase("compiler")
            before=os.fstat(spoolfd)
            marker=outer/"compiler-terminal"
            with marker.open("xb") as f:
                execute([str(node),"--permission","--allow-fs-read="+str(tool),
                    "--allow-fs-read="+str(spool),"--allow-fs-write="+str(spool/"compilation.dat"),
                    "--allow-child-process","--allow-addons",str(bootstrap),str(src),str(tool),str(spool)],src,env,f)
            require(read_body(marker,256)==b"HUB_FROZEN_CANCEL_UNSEEDED_SPOOL_CLOSED\n")
            phase("spool")
            after=os.stat(spool,follow_symlinks=False)
            require((after.st_dev,after.st_ino,after.st_mode,after.st_uid)==
                (before.st_dev,before.st_ino,before.st_mode,before.st_uid) and
                os.listdir(spoolfd)==["compilation.dat"])
            with bridge.opened("compilation.dat",MODEF,dir_fd=spoolfd) as sfd:
                held=bridge.Anchored(bridge.Borrow(spoolfd,"compilation.dat",sfd),replay.MAX_SPOOL)
                data=replay.read_compiler_spool(bridge,held.s.st_size,lambda o,n:bridge.read_at(sfd,o,n))
                held.check()
                phase("closed-app")
                rows=replay.stitch_closed_app(bridge,data,members)
                count,digest=replay.materialize_and_replay(bridge,str(owner),ownfd,rows)
                held.check()
            phase("toolchain-post-source")
            verify_source()
            verify_installed(tool,locked,bridge.json_obj,"toolchain-post")
            phase("toolchain-post-ssh")
            reader.check()
            cache.check()
            read_again=bridge.consume_exact_archive_reader(reader,cache,package["package-lock.json"])
            require(replay.archive_snapshot(bridge,read_again)==member_snapshot and
                    all(read_body(tool/n,1024*1024)==b for n,b in package.items()))
    return count,digest

if __name__=="__main__":
    try:
        require(sys.flags.isolated and sys.dont_write_bytecode and len(sys.argv)==4)
        count,digest=main(*(Path(x) for x in sys.argv[1:]))
    except NpmCiFailure as exc:
        print("HUB_A9_UNSEEDED_APP_BYTES_REFUSED phase=npm-ci-exit class="+exc.result,file=sys.stderr)
        raise SystemExit(1) from None
    except (Exception, KeyboardInterrupt):
        print("HUB_A9_UNSEEDED_APP_BYTES_REFUSED phase="+PHASE,file=sys.stderr)
        raise SystemExit(1) from None
    print(f"HUB_A9_UNSEEDED_APP_BYTES_OK seed=not-run same-job-custody=false release-acceptance=false files={count} ssh=38 digest={digest}")
