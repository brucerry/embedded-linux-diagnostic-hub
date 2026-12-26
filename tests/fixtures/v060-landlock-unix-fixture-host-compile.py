#!/usr/bin/env python3
# Exact narrow derivative of actual XRes stock venue proof; dormant; no target execution.
import hashlib,json,os,re,selectors,stat,struct,subprocess,sys,time
OWNER_HOSTED_LL_FIXTURE_COMPILE_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
REPO_ID="1405501450"
REF="refs/heads/ci/v060-landlock-unix-fixture-runtime-one-handoff-20261226"
FROZEN="25940ec4a53b9fc16b681b75ffb31ee156298476"
FROZEN_TREE="4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
ORIGINAL={"sourceCommit":"8e933f9710c7649515e12f94634dab4fa3ac247b","sourceTree":"bd60c31a34916ae4bbd5eb9957c7766fd46c19d0","runId":"51941329469","runAttempt":"1","attestationId":"87079003","helperSHA256":"b9bb4696aed13db6b16d3f0588ee65a9b83786bf48c5d0c45b27da16e0b12307","manifestSHA256":"7ff620c08b8fa4e9eaf8603e3504c10cd26eba6d4d6d9fe9412744b9a55f52e1"}
ORIGINAL_DISASSEMBLY_SHA="73628413d79e2c4ae78936400b8dd016da9d67358afd2e5e89f5e67f4d4d2653"
REVIEW_EVIDENCE_SHA="2b775cbe0f1337960ceb071c4811536afc36f92352497d5bba83034bb476f041"
EXPECTED=ORIGINAL["helperSHA256"]
ACTIVE_ORIGINAL={"sourceCommit":"4df3fb4bb00d0bbd07e97813532830cc5bf32cd0","sourceTree":"72d64d539b835a4cda37eeb04b3aaad943b67dc3","runId":"51944318682","runAttempt":"1","attestationId":"87085258","helperSHA256":"e7f7fe5ccc74f357bba31348cba345e77b921be54119e79b4228f339ff65170b","manifestSHA256":"1e639b233de89a36ce5b8092f1151279b75feacd2cc243035d644e83d281fd0d"}
ACTIVE_EXPECTED=ACTIVE_ORIGINAL["helperSHA256"]
WORD_OFFSET=0x3064
SRC=("tests/fixtures/v060-landlock-unix-fixture.c",16743,"e3edacf87c647ad93671cd0f5cf5cb7e6ddc526044fb7e1520c73075d9e8fe35","fc5d9fe7c9786f3338c1b76cda02210250b34011")
VERIFY=("tests/fixtures/v060-landlock-unix-fixture-elf-verify.py",10891,"c07f15d3b8026b3834dcc3b1db987f191746a436294b988ce605f924156e735f","499bc6788133f1c16f728fe68295c9897f2f191c")
PRIOR="ccc4a64ecdb5806f3348f7c04d60684545a65f2c"
PRIOR_STOCK_BLOB="f0b222d3e723b06ec45662b425b98fdd79f8677d"
ENV={"PATH":"/usr/bin:/bin","LC_ALL":"C","LANG":"C","HOME":"/nonexistent"}
ACTIVE=False
CUSTODY_UNKNOWN=False
END=None
PHASE="authorization"
phase="stock-initial"
COMPLETED=[]
MILESTONES=()
class Refused(Exception):pass
def park_unknown():
 global CUSTODY_UNKNOWN
 CUSTODY_UNKNOWN=True
 try:print("HUB_XRES_STATIC_STATUS_CUSTODY_UNKNOWN",flush=True)
 except BaseException:pass
 while True:
  try:time.sleep(1)
  except BaseException:pass
def known_open(*args,**kwargs):
 try:return os.open(*args,**kwargs)
 except OSError:raise
 except BaseException:park_unknown()
def known_pipe2(*args):
 try:return os.pipe2(*args)
 except OSError:raise
 except BaseException:park_unknown()
def known_close(fd):
 try:os.close(fd)
 except BaseException:park_unknown()
def mark(name):
 need(len(COMPLETED)<len(MILESTONES) and name==MILESTONES[len(COMPLETED)])
 COMPLETED.append(name)
def need(x):
 if not x:raise Refused()
def sha(b):return hashlib.sha256(b).hexdigest()
def stamp(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def clean(fd):return not any(k.startswith("system.posix_acl") or k=="security.capability" for k in os.listxattr(fd))
def remain(limit=None):
 if limit is None:limit=END
 need(limit is not None);v=min(limit,END)-time.monotonic();need(v>0);return v
def run(argv,cap,seconds=10,stdin=None,cwd="/",env=ENV,allow_missing=False,compile_diagnostic=False):
 # Direct known child only; bounded concurrent stdout/stderr, no shell/signals.
 global ACTIVE
 need(not ACTIVE and type(cap) is int and 0<cap<=4*1024**2 and
      type(seconds) is int and 0<seconds<=45 and type(argv) in (tuple,list) and
      bool(argv) and all(type(v) is str and "\0" not in v for v in argv) and argv[0].startswith("/"))
 need(type(compile_diagnostic) is bool and (not compile_diagnostic or (PHASE=="compile-driver" and cap==4096 and seconds==30 and not allow_missing and "-Werror" in argv and "-S" in argv)))
 limit=min(END,time.monotonic()+seconds);remain(limit);ACTIVE=True
 try:
  p=subprocess.Popen(tuple(argv),stdin=subprocess.DEVNULL if stdin is None else stdin,
                     stdout=subprocess.PIPE,stderr=subprocess.PIPE,close_fds=True,shell=False,cwd=cwd,env=env)
 except BaseException:
  print("HUB_XRES_STOCK_CHILD_ACQUISITION_UNKNOWN",flush=True)
  while True:time.sleep(1)
 streams=(p.stdout,p.stderr);caps=(cap,4096);buf=[bytearray(),bytearray()]
 try:
  need(all(s is not None for s in streams))
  try:sel=selectors.DefaultSelector()
  except BaseException:park_unknown()
  try:
   for i,s in enumerate(streams):os.set_blocking(s.fileno(),False);sel.register(s,selectors.EVENT_READ,i)
   while sel.get_map():
    events=sel.select(remain(limit));need(bool(events))
    for key,event in events:
     need(event==selectors.EVENT_READ);remain(limit);i=key.data
     b=os.read(key.fileobj.fileno(),min(65536,caps[i]+1-len(buf[i])))
     if not b:sel.unregister(key.fileobj);continue
     buf[i].extend(b);need(len(buf[i])<=caps[i])
  finally:
   try:sel.close()
   except BaseException:park_unknown()
  code=p.wait(timeout=remain(limit));remain(limit)
 finally:
  closure_error=False
  for s in streams:
   if s is not None:
    try:s.close()
    except BaseException:closure_error=True
  if p.poll() is None:
   try:p.wait(timeout=max(0,min(2,END-time.monotonic())))
   except subprocess.TimeoutExpired:
    print("HUB_XRES_STOCK_CHILD_RETIREMENT_UNKNOWN",flush=True)
    while p.poll() is None:time.sleep(1)
    need(not closure_error);ACTIVE=False
    raise Refused()
  need(not closure_error);ACTIVE=False
 need(p.returncode==code and all(s.closed for s in streams));remain(limit)
 if compile_diagnostic:
  # Exact bounded completed-child observation only; never emit compiler text or paths.
  # Option suffix occurrences on GCC error lines, not inferred root cause or source line.
  err=bytes(buf[1])
  tags=(b"[-Werror=misleading-indentation]",b"[-Werror=unused-function]",b"[-Werror=unused-variable]",b"[-Werror=unused-parameter]",b"[-Werror=attributes]",b"[-Werror=return-type]",b"[-Werror=maybe-uninitialized]",b"[-Werror=uninitialized]",b"[-Werror=array-bounds]")
  lines=[x for x in err.splitlines() if b": error: " in x or b": fatal error: " in x]
  counts=[sum(x.rstrip().endswith(t) for x in lines) for t in tags]
  status="zero" if code==0 else "one" if code==1 else "other-positive" if code>0 else "signal"
  print("HUB_LL_FIXTURE_COMPILER_RETIRED status="+status+" stdout="+str(len(buf[0]))+" stderr="+str(len(err))+" errorLines="+str(len(lines))+" knownOptions="+",".join(str(x) for x in counts)+" otherErrorLines="+str(len(lines)-sum(counts)),flush=True)
 if allow_missing and code==1:
  need(len(argv)==3 and argv[0]=="/usr/bin/dpkg-query" and argv[1]=="-S" and
       not buf[0] and bytes(buf[1])==("dpkg-query: no path found matching pattern "+argv[2]+"\n").encode("ascii"))
  return None
 need(code==0 and not buf[1]);return bytes(buf[0])

# Hosted Jammy stock compiler/X11 preflight, source only.
# Requires parent need, sha, stamp, clean, run, ENV and phase.
# Trusted protected installed stock-image baseline, local MD5 consistency only.
import hashlib,json,os,re,stat,struct
S_ROLES=frozenset(("dpkg","base-files","gcc-11","gcc-11-base","cpp-11","binutils","binutils-common","binutils-x86-64-linux-gnu","libgcc-11-dev","libgcc-s1","libstdc++6","libc6","libc6-dev","linux-libc-dev","libx11-dev","libxext-dev","x11proto-dev","libx11-6","libxext6","libxcb1","libxcb1-dev","libxau6","libxau-dev","libxdmcp6","libxdmcp-dev","libbsd0","libmd0","libzstd1","zlib1g","libgmp10","libmpfr6","libmpc3","libisl23","libctf0","libctf-nobfd0","libjansson4","libtinfo6","libncursesw6","libexpat1","liblzma5","libbz2-1.0","libselinux1","libpcre2-8-0","libcrypt1"))
S_REQUIRED=frozenset(("gcc-11","cpp-11","binutils-x86-64-linux-gnu","libgcc-11-dev","libc6-dev","linux-libc-dev","libx11-dev","libxext-dev","x11proto-dev"))
S_GCC="/usr/lib/gcc/x86_64-linux-gnu/11"
S_LIB="/usr/lib/x86_64-linux-gnu"
S_QUERY="/usr/bin/dpkg-query"
S_HELD={};S_ALIAS={};S_OWNER={};S_META={};S_PACKAGES={};S_HEADERS=set();S_ELF={};S_READY=False
S_STOCK_CAP=64*1024**2
# Two actual refused Jammy 2.38 private library edges, not a new generic role.
S_BINUTILS_PRIVATE=frozenset(("libbfd-2.38-system.so","libopcodes-2.38-system.so"))
S_BINUTILS_PARENT=frozenset(("binutils-x86-64-linux-gnu","libctf0","libbinutils"))
S_BINUTILS_EDGES=set()
def s_protected(st):
 return st.st_uid==st.st_gid==0 and not st.st_mode&0o022
def s_clean_path(p):
 need(not any(k.startswith("system.posix_acl") or k=="security.capability" for k in os.listxattr(p,follow_symlinks=False)))
def s_path(p):
 # Only fixed stock canonical and root-owned symlink-chain components. No
 # writable ancestor, arbitrary command search, or unchecked usrmerge fallback.
 need(type(p) is str and p.startswith("/") and len(p)<=512 and p.isascii() and re.fullmatch(r"/[A-Za-z0-9_+.@/~:-]+",p) is not None)
 pending=p.split("/")[1:];base=[];links=[];hops=0
 root=os.lstat("/");need(stat.S_ISDIR(root.st_mode) and s_protected(root) and not os.access("/",os.W_OK,effective_ids=True));s_clean_path("/")
 while pending:
  part=pending.pop(0)
  if part==".":continue
  if part=="..":need(bool(base));base.pop();continue
  need(bool(part));q="/"+"/".join(base+[part]);need(len(q)<=512)
  st=os.lstat(q);need(st.st_uid==st.st_gid==0);s_clean_path(q)
  if stat.S_ISLNK(st.st_mode):
   hops+=1;need(hops<=16);target=os.readlink(q);need(0<len(target)<=512 and target.isascii() and re.fullmatch(r"[A-Za-z0-9_+.@/~:-]+",target) is not None)
   links.append((q,stamp(st),target))
   if target.startswith("/"):base=[];target=target[1:]
   pending=target.split("/")+pending;continue
  need(s_protected(st) and not os.access(q,os.W_OK,effective_ids=True))
  if pending:need(stat.S_ISDIR(st.st_mode))
  else:need(stat.S_ISREG(st.st_mode) and st.st_nlink>=1)
  base.append(part)
 final="/"+"/".join(base)
 need(os.path.realpath(p,strict=True)==final and (final.startswith("/usr/") or final.startswith("/var/lib/dpkg/info/")))
 return final,tuple(links)
def s_raw(f,n):
 need(0<n<=S_STOCK_CAP);parts=[];pos=0
 while pos<n:
  b=os.pread(f,min(1024*1024,n-pos),pos);need(0<len(b)<=n-pos);parts.append(b);pos+=len(b)
 need(os.pread(f,1,n)==b"");return b"".join(parts)
def s_bind(p,cap=S_STOCK_CAP):
 q,alias=s_path(p)
 if p in S_ALIAS:need(S_ALIAS[p]==(q,alias))
 else:
  need(len(S_ALIAS)<512);S_ALIAS[p]=(q,alias)
 if q not in S_HELD:
  need(len(S_HELD)<384)
  f=known_open(q,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
  try:
   st=os.fstat(f)
   need(stat.S_ISREG(st.st_mode) and s_protected(st) and 0<st.st_size<=cap and stamp(st)==stamp(os.lstat(q)) and clean(f))
   raw=s_raw(f,st.st_size);need(stamp(os.fstat(f))==stamp(os.lstat(q))==stamp(st) and clean(f))
   S_HELD[q]=(f,stamp(st),st.st_size,sha(raw),hashlib.md5(raw,usedforsecurity=False).hexdigest())
  except BaseException:known_close(f);raise
 f,ident,n,digest,md=S_HELD[q];need(n<=cap and stamp(os.fstat(f))==stamp(os.lstat(q))==ident and clean(f))
 return q
def s_data(q):
 f,ident,n,digest,md=S_HELD[q];b=s_raw(f,n);need(sha(b)==digest and stamp(os.fstat(f))==stamp(os.lstat(q))==ident and clean(f));return b
def s_md5(owner,arch):
 if owner in S_META:return S_META[owner]
 base=owner.split(":")[0]
 candidates=sorted(set(("/var/lib/dpkg/info/"+base+".md5sums","/var/lib/dpkg/info/"+base+":"+arch+".md5sums")))
 present=[p for p in candidates if os.path.lexists(p)]
 need(len(present)==1);q=s_bind(present[0],2*1024**2);b=s_data(q);need(b.endswith(b"\n"))
 rows={}
 for line in b[:-1].split(b"\n"):
  m=re.fullmatch(rb"([a-f0-9]{32})  ([ -~]+)",line);need(m is not None)
  name=m[2].decode("ascii");need(not name.startswith("/") and all(x not in ("",".","..") for x in name.split("/")) and name not in rows);rows[name]=m[1].decode("ascii")
 need(bool(rows));S_META[owner]=rows;return rows
def s_owner_name(q):
 candidates=[q]
 if q.startswith("/usr/lib/"):candidates.append(q[4:])
 elif q.startswith("/usr/bin/"):candidates.append(q[4:])
 for p in candidates:
  if p!=q:
   if not os.path.lexists(p):continue
   need(s_bind(p)==q)
  b=run((S_QUERY,"-S",p),4096,allow_missing=True)
  if b is None:continue
  m=re.fullmatch(rb"([a-z0-9+.-]+(?::amd64)?): (/[^\n]+)\n",b);need(m is not None and m[2].decode("ascii")==p)
  owner=m[1].decode("ascii");need(owner.split(":")[0] in S_ROLES);return owner,p
 need(False)
def s_package(owner):
 if owner not in S_PACKAGES:
  b=run((S_QUERY,"-W","-f=${binary:Package}\t${Version}\t${Architecture}\t${Status}\n",owner),4096)
  m=re.fullmatch(rb"([a-z0-9+.-]+(?::amd64)?)\t([A-Za-z0-9.+:~_-]{1,128})\t(amd64|all)\tinstall ok installed\n",b)
  need(m is not None)
  actual=m[1].decode("ascii");arch=m[3].decode("ascii")
  need(actual==owner or arch=="amd64" and actual==owner+":amd64")
  row={"name":actual,"version":m[2].decode("ascii"),"arch":arch}
  if actual in S_PACKAGES:need(S_PACKAGES[actual]==row)
  S_PACKAGES[actual]=row;S_PACKAGES[owner]=row
 return S_PACKAGES[owner]
def s_owned(p,cap=S_STOCK_CAP):
 q=s_bind(p,cap)
 if q not in S_OWNER:
  owner,dbpath=s_owner_name(q);meta=s_package(owner);md=s_md5(owner,meta["arch"])
  need(dbpath[1:] in md and md[dbpath[1:]]==S_HELD[q][4]);S_OWNER[q]=(owner,dbpath)
 # The two scoped private providers are never accepted by the ordinary path,
 # even after a genuine edge has admitted them to the native closure cache.
 need(S_OWNER[q][0].split(":")[0] in S_ROLES)
 return q
def s_elf(q):
 if q in S_ELF:return S_ELF[q]
 data=s_data(q);need(len(data)>=64 and data[:7]==b"\x7fELF\x02\x01\x01")
 et,em,ev,entry,po,so,flags,eh,pe,pn,se,sn,ss=struct.unpack_from("<HHIQQQIHHHHHH",data,16)
 need(et in (2,3) and em==62 and ev==1 and eh==64 and pe==56 and 1<=pn<=128 and 64<=po<=len(data) and po+56*pn<=len(data))
 segs=[struct.unpack_from("<IIQQQQQQ",data,po+i*56) for i in range(pn)]
 loads=[r for r in segs if r[0]==1];dyn=[r for r in segs if r[0]==2];interps=[r for r in segs if r[0]==3]
 need(bool(loads) and len(dyn)<=1 and len(interps)<=1 and all(r[2]+r[5]<=len(data) and r[5]<=r[6] for r in segs))
 interp=None
 if interps:
  r=interps[0];b=data[r[2]:r[2]+r[5]];need(b==b"/lib64/ld-linux-x86-64.so.2\0");interp=b[:-1].decode("ascii")
 needed=[]
 if dyn:
  r=dyn[0];need(r[5]%16==0 and 0<r[5]<=65536);entries=[];ended=False
  for off in range(r[2],r[2]+r[5],16):
   tag,val=struct.unpack_from("<qQ",data,off)
   if tag==0:ended=True;break
   need(tag not in (15,29,0x6ffffefb,0x6ffffefc,0x7ffffffd,0x7fffffff));entries.append((tag,val))
  need(ended);strva=[v for t,v in entries if t==5];strsz=[v for t,v in entries if t==10];need(len(strva)==len(strsz)==1 and 0<strsz[0]<=2*1024**2)
  loc=[r[2]+strva[0]-r[3] for r in loads if r[3]<=strva[0] and strva[0]+strsz[0]<=r[3]+r[5]]
  need(len(loc)==1);tab=data[loc[0]:loc[0]+strsz[0]]
  for t,v in entries:
   if t!=1:continue
   need(0<=v<len(tab));end=tab.find(b"\0",v);need(v<end<=v+128)
   name=tab[v:end].decode("ascii");need((name=="ld-linux-x86-64.so.2" or re.fullmatch(r"lib[A-Za-z0-9_+.-]+\.so(?:\.[A-Za-z0-9_+.-]+)*",name) is not None) and name not in needed);needed.append(name)
 S_ELF[q]={"needed":needed,"interpreter":interp};return S_ELF[q]
def s_binutils_edge(source,name):
 # Only an actual ordinary or recursively admitted BFD-family DT_NEEDED
 # edge from a currently held, protected, checksum-bound source may admit
 # either of the two exact previously observed private provider basenames.
 need(type(source) is str and source in S_HELD and source in S_OWNER and source in S_ELF and name in S_BINUTILS_PRIVATE)
 need("libbinutils" not in S_ROLES)
 source_owner=S_OWNER[source][0];source_role=source_owner.split(":")[0]
 need(source_role in S_BINUTILS_PARENT and name in s_elf(source)["needed"])
 if source_role=="libbinutils":
  need(any(source==S_LIB+"/"+n for _,n in S_BINUTILS_EDGES))
 else:need(source_role in S_ROLES)
 s_data(source)
 path=S_LIB+"/"+name;q=s_bind(path);need(q==path)
 # The actual protected canonical stock file must belong to the exact
 # private package and same installed amd64 source version as binutils.
 b=run((S_QUERY,"-S",q),4096);m=re.fullmatch(rb"(libbinutils(?::amd64)?): (/[^\n]+)\n",b)
 need(m is not None and m[2].decode("ascii")==q);owner=m[1].decode("ascii")
 meta=s_package(owner);bn=s_package("binutils-x86-64-linux-gnu");bc=s_package("binutils-common");sm=s_package(source_owner)
 need(meta["arch"]==bn["arch"]==bc["arch"]==sm["arch"]=="amd64" and meta["version"]==bn["version"]==bc["version"]==sm["version"])
 md=s_md5(owner,meta["arch"]);need(q[1:] in md and md[q[1:]]==S_HELD[q][4])
 # Only a shared x64 ELF parsed through the original strict loader policy.
 # The actual DT_NEEDED name is the materialized canonical basename, not
 # an interpreter, arbitrary library search or other package file.
 e=s_elf(q);raw=s_data(q)
 need(raw[:7]==b"\x7fELF\x02\x01\x01" and struct.unpack_from("<H",raw,16)[0]==3 and e["interpreter"] is None)
 if q in S_OWNER:need(S_OWNER[q]==(owner,q))
 else:S_OWNER[q]=(owner,q)
 need(len(S_BINUTILS_EDGES)<64 or (source,name) in S_BINUTILS_EDGES)
 S_BINUTILS_EDGES.add((source,name));return q
def s_native_closure(paths):
 global phase
 need(not S_BINUTILS_EDGES)
 todo=[s_owned(p) for p in paths];seen=set()
 while todo:
  q=todo.pop()
  if q in seen:continue
  need(len(seen)<96);seen.add(q);e=s_elf(q)
  if e["interpreter"]:todo.append(s_owned(e["interpreter"]))
  for name in e["needed"]:
   p=S_LIB+"/"+name;need(os.path.lexists(p))
   if name in S_BINUTILS_PRIVATE:
    phase="stock-binutils-private-edge";todo.append(s_binutils_edge(q,name));phase="stock-tools"
   else:todo.append(s_owned(p))
 # The two known actual edges must both have been seen and both provider
 # objects must have been recursively checked under the same closure.
 phase="stock-binutils-private-edge"
 need({name for _,name in S_BINUTILS_EDGES}==S_BINUTILS_PRIVATE and all(S_LIB+"/"+n in seen for n in S_BINUTILS_PRIVATE))
 phase="stock-tools"
 return sorted(seen)
def stock_recheck():
 for p,(q,a) in S_ALIAS.items():need(s_path(p)==(q,a))
 for q,(f,ident,n,digest,md) in S_HELD.items():need(stamp(os.fstat(f))==stamp(os.lstat(q))==ident and clean(f) and sha(s_raw(f,n))==digest and stamp(os.fstat(f))==stamp(os.lstat(q))==ident and clean(f))
def stock_close():
 while S_HELD:
  q=next(iter(S_HELD));f=S_HELD.pop(q)[0];known_close(f)

def local_source(path,size,digest,git):
 a=os.lstat(path);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and a.st_size==size and a.st_uid==os.getuid() and not a.st_mode&0o7022 and os.path.realpath(path,strict=True)==path)
 f=known_open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:
  need(stamp(os.fstat(f))==stamp(a) and clean(f))
  raw=s_raw(f,size);need(sha(raw)==digest and hashlib.sha1(("blob %d\0"%size).encode()+raw,usedforsecurity=False).hexdigest()==git)
  need(stamp(os.fstat(f))==stamp(os.lstat(path))==stamp(a) and clean(f))
 finally:known_close(f)
 return stamp(a)
def local_output(path,cap,mode):
 a=os.lstat(path);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and 0<a.st_size<=cap and stat.S_IMODE(a.st_mode)==mode and os.path.realpath(path,strict=True)==path)
 f=known_open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:
  need(stamp(os.fstat(f))==stamp(a) and clean(f));raw=s_raw(f,a.st_size)
  need(stamp(os.fstat(f))==stamp(os.lstat(path))==stamp(a) and clean(f));return stamp(a),raw
 finally:known_close(f)
def write_exact(path,raw,cap=262144):
 f=known_open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW|os.O_CLOEXEC,0o400)
 try:
  need(os.write(f,raw)==len(raw));os.fsync(f)
 finally:known_close(f)
 need(local_output(path,cap,0o400)[1]==raw)
def s_meta_line(argv):
 b=run(argv,4096);need(b.endswith(b"\n") and b.count(b"\n")==1)
 return b[:-1].decode("ascii")
def s_gcc_path(value,expected):
 if "/" not in value:
  need(value in ("as","ld","collect2"));value="/usr/bin/"+value
 else:need(value.startswith("/") and re.fullmatch(r"/[A-Za-z0-9_+./~-]+",value) is not None);value=os.path.normpath(value)
 q=s_owned(value);need(q==s_owned(expected));return q

def narrow_stock():
 global phase
 need(os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid() and not any(k.startswith("LD_") or k in ("CPATH","C_INCLUDE_PATH","CPLUS_INCLUDE_PATH","OBJC_INCLUDE_PATH","GCC_EXEC_PREFIX","COMPILER_PATH","LIBRARY_PATH") for k in os.environ) and not os.path.lexists("/etc/ld.so.preload"))
 phase="stock-protection"
 q=s_bind(S_QUERY,2*1024**2);need(q==S_QUERY)
 md=s_md5("dpkg","amd64");need(md.get("usr/bin/dpkg-query")==S_HELD[q][4]);S_OWNER[q]=("dpkg","/usr/bin/dpkg-query");s_package("dpkg")
 phase="stock-packages"
 osrelease=s_data(s_owned("/etc/os-release",16384));need(os.uname().machine=="x86_64" and osrelease.endswith(b"\n"))
 osrows=osrelease.decode("ascii").splitlines();need(sum(x in ("ID=ubuntu","ID=\"ubuntu\"") for x in osrows)==1 and sum(x in ("VERSION_ID=22.04","VERSION_ID=\"22.04\"") for x in osrows)==1)
 bn=s_package("binutils-x86-64-linux-gnu");bc=s_package("binutils-common");gcc=s_package("gcc-11");cpp=s_package("cpp-11")
 need(bn["arch"]==bc["arch"]=="amd64" and bn["version"]==bc["version"] and re.fullmatch(r"2\.38[-+~.0-9A-Za-z]+",bn["version"]) is not None)
 need(gcc["arch"]==cpp["arch"]=="amd64" and gcc["version"]==cpp["version"] and re.fullmatch(r"11\.[0-9]+\.[0-9]+[-+~.0-9A-Za-z]+",gcc["version"]) is not None)
 phase="stock-tools"
 cc=s_owned("/usr/bin/gcc-11");cc1=s_owned(S_GCC+"/cc1");aspath=s_owned("/usr/bin/as");ld=s_owned("/usr/bin/ld");dump=s_owned("/usr/bin/objdump")
 need(cc in ("/usr/bin/gcc-11","/usr/bin/x86_64-linux-gnu-gcc-11") and cc1==S_GCC+"/cc1")
 need(S_OWNER[cc][0].split(":")[0]=="gcc-11" and S_OWNER[cc1][0].split(":")[0] in ("gcc-11","cpp-11"))
 need(aspath=="/usr/bin/x86_64-linux-gnu-as" and ld in ("/usr/bin/x86_64-linux-gnu-ld","/usr/bin/x86_64-linux-gnu-ld.bfd") and dump=="/usr/bin/x86_64-linux-gnu-objdump")
 need(all(S_OWNER[x][0].split(":")[0]=="binutils-x86-64-linux-gnu" for x in (aspath,ld,dump)))
 native=s_native_closure([q,cc,cc1,aspath,ld,dump]);stock_recheck()
 phase="stock-gcc-metadata"
 need(s_meta_line((cc,"-dumpmachine"))=="x86_64-linux-gnu" and re.fullmatch(r"11(?:\.\d+){1,2}",s_meta_line((cc,"-dumpfullversion"))) is not None)
 for role,p in (("cc1",cc1),("as",aspath),("ld",ld)):need(s_gcc_path(s_meta_line((cc,"-print-prog-name="+role)),p)==p)
 stock_recheck()
 return cc,aspath,ld,dump,native
def stock_record():
 rows=[]
 for q in sorted(S_HELD):
  f,ident,n,digest,md=S_HELD[q];owner=S_OWNER.get(q)
  rows.append({"path":q,"bytes":n,"sha256":digest,"md5":md,"owner":owner[0] if owner else None,"owner_path":owner[1] if owner else None})
 return {"schema":1,"trust":"protected-current-hosted-stock-local-md5-not-independent-package-signature",
  "priorSourceCommit":PRIOR,"priorSourceBlob":PRIOR_STOCK_BLOB,"files":rows,
  "native":[{"path":q,**S_ELF[q]} for q in sorted(S_ELF)],
  "packages":[S_PACKAGES[p] for p in sorted(S_PACKAGES) if S_PACKAGES[p]["name"]==p],
  "scoped_binutils_edges":[{"source":src,"needed":name} for src,name in sorted(S_BINUTILS_EDGES)]}
def build_case(expected_runtime,root,cc,aspath,ld,dump,src,ver,i,j):
 global PHASE
 need(type(expected_runtime) is int and expected_runtime in (0,1))
 print("HUB_LL_RUNTIME_PAIR_CASE runtime="+str(expected_runtime),flush=True)
 PHASE="stage"
 stage=root+("/hub-landlock-unix-fixture-compile" if expected_runtime==0 else "/hub-landlock-unix-fixture-runtime-one");need(not os.path.lexists(stage));os.mkdir(stage,0o700)
 st=os.lstat(stage);need(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700 and not os.listdir(stage))
 os.umask(0o077)
 env=dict(ENV,HOME=stage,TMPDIR=stage,TZ="UTC")
 PHASE="compile-precheck"
 stock_recheck();need(local_source(src,*SRC[1:])==i)
 PHASE="compile-driver"
 compile_cmd=(cc,"-std=gnu11","-O2","-ffreestanding","-fno-builtin","-fno-stack-protector","-fno-pie","-fno-pic","-fno-asynchronous-unwind-tables","-fno-unwind-tables","-fno-tree-loop-distribute-patterns","-fno-stack-clash-protection","-fcf-protection=none","-fno-ident","-mno-sse","-mno-mmx","-msoft-float","-Wall","-Wextra","-Werror","-nostdinc","-DHUB_LL_FIXTURE_SOURCE_ADMITTED=1",("-DHUB_LL_FIXTURE_RUNTIME_ADMITTED="+str(expected_runtime)),"-S",src,"-o","fixture.s")
 need(run(compile_cmd,4096,30,cwd=stage,env=env,compile_diagnostic=True)==b"")
 PHASE="compile-assembly-readback"
 assembly=local_output(stage+"/fixture.s",524288,0o600)
 PHASE="assemble"
 stock_recheck();need(local_source(src,*SRC[1:])==i)
 need(run((aspath,"--64","-o","fixture.o","fixture.s"),4096,20,cwd=stage,env=env)==b"")
 obj=local_output(stage+"/fixture.o",262144,0o600)
 stock_recheck();need(local_output(stage+"/fixture.s",524288,0o600)==assembly)
 PHASE="link"
 need(run((ld,"-m","elf_x86_64","-static","-nostdlib","-z","noexecstack","--build-id=none","-e","_start","-o","UXSCOPE.EXE","fixture.o"),4096,20,cwd=stage,env=env)==b"")
 stock_recheck();need(local_output(stage+"/fixture.o",262144,0o600)==obj)
 helper=stage+"/UXSCOPE.EXE";hident,hraw=local_output(helper,262144,0o700)
 need(len(hraw)==15000 and (expected_runtime!=0 or sha(hraw)==EXPECTED))
 PHASE="disassemble"
 # Pure static object inspection only. Never invoke helper, not even help/version.
 dis=run((dump,"-d","-w","-z","UXSCOPE.EXE"),2*1024**2,20,cwd=stage,env=env)
 need(0<len(dis)<=2*1024**2 and (expected_runtime!=0 or sha(dis)==ORIGINAL_DISASSEMBLY_SHA));dpath=stage+"/disassembly.txt";write_exact(dpath,dis,2*1024**2)
 stock_recheck();need(local_output(helper,262144,0o700)==(hident,hraw))
 PHASE="verify"
 out=run(("/usr/bin/python3","-I","-B","-S",ver,helper,dpath,str(expected_runtime)),8192,20,cwd=stage,env=env)
 v=json.loads(out.decode("ascii"));need(type(v) is dict and set(v)=={"textBytes","instructions","syscallSites","directSyscallNumberCandidates","candidateSyscallNumbers","staticByteCoverage","perSiteArgumentsProved","controlFlowProved","runtimeFlagZero","runtimeFlagValue","runtimeGateRetained","bodyRetained","targetExecuted"})
 need(type(v["syscallSites"]) is int and v["syscallSites"]==1 and type(v["directSyscallNumberCandidates"]) is int and 24<=v["directSyscallNumberCandidates"]<=20000 and type(v["textBytes"]) is int and 1024<v["textBytes"]<=65536 and type(v["instructions"]) is int and 0<v["instructions"]<=20000 and type(v["candidateSyscallNumbers"]) is list and len(v["candidateSyscallNumbers"])<=35 and all(type(x) is int and x>=0 for x in v["candidateSyscallNumbers"]) and type(v["runtimeFlagValue"]) is int and v["runtimeFlagValue"]==expected_runtime and v["runtimeFlagZero"] is (expected_runtime==0) and all(v[k] is True for k in ("runtimeGateRetained","bodyRetained","staticByteCoverage")) and all(v[k] is False for k in ("perSiteArgumentsProved","controlFlowProved","targetExecuted")))
 stock_recheck();need(local_source(src,*SRC[1:])==i and local_source(ver,*VERIFY[1:])==j and local_output(helper,262144,0o700)==(hident,hraw) and local_output(stage+"/fixture.s",524288,0o600)==assembly and local_output(stage+"/fixture.o",262144,0o600)==obj and local_output(dpath,2*1024**2,0o400)[1]==dis)
 return stage,helper,hident,hraw,assembly,obj,dis,v
def main():
 global END,PHASE
 need(OWNER_HOSTED_LL_FIXTURE_COMPILE_APPROVED is True and len(sys.argv)==1)
 END=time.monotonic()+420
 need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules)
 need(os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64")
 need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")==REPO_ID and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_EVENT_NAME")=="push")
 commit=os.environ.get("GITHUB_SHA","");tree=os.environ.get("HUB_LL_TREE","");src_manifest=os.environ.get("HUB_LL_SOURCE_MANIFEST_SHA256","");runid=os.environ.get("GITHUB_RUN_ID","")
 need(re.fullmatch(r"[0-9a-f]{40}",commit) and re.fullmatch(r"[0-9a-f]{40}",tree) and re.fullmatch(r"[0-9a-f]{64}",src_manifest) and re.fullmatch(r"[0-9]{1,24}",runid))
 ws=os.environ["GITHUB_WORKSPACE"];root=os.environ["RUNNER_TEMP"];need(os.path.realpath(ws,strict=True)==ws and os.path.realpath(root,strict=True)==root and ws!=root)
 for p in (ws,root):
  st=os.lstat(p);need(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and not st.st_mode&0o022)
 src=ws+"/"+SRC[0];ver=ws+"/"+VERIFY[0];i=local_source(src,*SRC[1:]);j=local_source(ver,*VERIFY[1:])
 PHASE="stock"
 try:
  cc,aspath,ld,dump,native=narrow_stock()
  print("HUB_LL_FIXTURE_STOCK_COMPLETE",flush=True)
  zero_case=build_case(0,root,cc,aspath,ld,dump,src,ver,i,j)
  PHASE="old-exact-match"
  zs,zh,zi,zraw,za,zo,zdis,zv=zero_case
  need(len(zraw)==15000 and sha(zraw)==EXPECTED and sha(zdis)==ORIGINAL_DISASSEMBLY_SHA and zraw[WORD_OFFSET:WORD_OFFSET+4]==bytes(4))
  stage,helper,hident,hraw,assembly,obj,dis,v=build_case(1,root,cc,aspath,ld,dump,src,ver,i,j)
  PHASE="raw-pair-equality"
  need(len(hraw)==len(zraw)==15000 and zraw[WORD_OFFSET:WORD_OFFSET+4]==bytes(4) and hraw[WORD_OFFSET:WORD_OFFSET+4]==b"\x01\x00\x00\x00")
  need(zraw[:WORD_OFFSET]==hraw[:WORD_OFFSET] and zraw[WORD_OFFSET+4:]==hraw[WORD_OFFSET+4:] and [k for k,(a,c) in enumerate(zip(zraw,hraw)) if a!=c]==[WORD_OFFSET])
  need(dis==zdis and all(v[k]==zv[k] for k in v if k not in ("runtimeFlagZero","runtimeFlagValue")))
  PHASE="active-exact-match"
  need(sha(hraw)==ACTIVE_EXPECTED)
  stock_recheck();need(local_output(zh,262144,0o700)==(zi,zraw) and local_output(zs+"/fixture.s",524288,0o600)==za and local_output(zs+"/fixture.o",262144,0o600)==zo and local_output(zs+"/disassembly.txt",2*1024**2,0o400)[1]==zdis)
  need(sorted(os.listdir(zs))==["UXSCOPE.EXE","disassembly.txt","fixture.o","fixture.s"])
  PHASE="manifest"
  manifest={"schema":"hub-landlock-unix-fixture-runtime-one-handoff-v1","repo":REPO,"repositoryId":REPO_ID,"ref":REF,"commit":commit,"tree":tree,"runId":runid,"runAttempt":1,"sourceTreeDigest":src_manifest,"frozenCommit":FROZEN,"frozenTree":FROZEN_TREE,"source":{"bytes":SRC[1],"sha256":SRC[2],"git":SRC[3]},"verifier":{"bytes":VERIFY[1],"sha256":VERIFY[2],"git":VERIFY[3]},"helper":{"bytes":len(hraw),"sha256":sha(hraw)},"assembly":{"bytes":len(assembly[1]),"sha256":sha(assembly[1])},"object":{"bytes":len(obj[1]),"sha256":sha(obj[1])},"disassembly":{"bytes":len(dis),"sha256":sha(dis)},"inspection":v,"oldInspection":zv,"stock":stock_record(),"original":ORIGINAL,"activeOriginal":ACTIVE_ORIGINAL,"activeOriginalHelperDigestMatched":True,"activeOriginalManifestDigestSignedOnly":True,"activeOriginalManifestBodyVerifiedHere":False,"activeOriginalAttestationCryptographicallyVerifiedHere":False,"originalDisassemblySHA256":ORIGINAL_DISASSEMBLY_SHA,"dormantReviewEvidenceSHA256":REVIEW_EVIDENCE_SHA,"oldHelperDigestMatched":True,"oldHelperBytes":len(zraw),"runtimeWordOffset":WORD_OFFSET,"oldRuntimeWordHex":zraw[WORD_OFFSET:WORD_OFFSET+4].hex(),"newRuntimeWordHex":hraw[WORD_OFFSET:WORD_OFFSET+4].hex(),"allOtherBytesIdentical":True,"actualChangedByteCount":1,"disassemblyIdentical":True,"originalManifestBodyVerifiedHere":False,"originalAttestationCryptographicallyVerifiedHere":False,"independentPairMachineReviewRequired":True,"runtimeFlagValue":1,"runtimeExecutionAdmission":False,"helperExecuted":False,"policyApplied":False,"releaseAcceptance":False}
  raw=(json.dumps(manifest,ensure_ascii=True,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode("ascii");need(len(raw)<=262144)
  mpath=stage+"/build-manifest.json";write_exact(mpath,raw)
  stock_recheck();need(local_output(helper,262144,0o700)==(hident,hraw) and local_output(zh,262144,0o700)==(zi,zraw) and local_output(mpath,262144,0o400)[1]==raw and sorted(os.listdir(stage))==["UXSCOPE.EXE","build-manifest.json","disassembly.txt","fixture.o","fixture.s"])
  output=os.environ["GITHUB_OUTPUT"];a=os.lstat(output);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and a.st_uid==os.getuid() and not a.st_mode&0o022)
  f=known_open(output,os.O_WRONLY|os.O_APPEND|os.O_NOFOLLOW|os.O_CLOEXEC)
  try:
   need(stamp(os.fstat(f))==stamp(a));payload=("helper_sha256="+sha(hraw)+"\nmanifest_sha256="+sha(raw)+"\n").encode("ascii");need(os.write(f,payload)==len(payload))
  finally:known_close(f)
  print("HUB_LL_RUNTIME_ONE_MATCHING_COMPILE_COMPLETE activeOriginalDigestMatched=true oldDigestMatched=true runtimeWordOffset=0x3064 changedBytes=1 allOtherBytesIdentical=true disassemblyIdentical=true runtimeFlagValue=1 runtimeExecutionAdmission=false independentPairMachineReviewRequired=true helperExecuted=false releaseAcceptance=false",flush=True)
 finally:
  if ACTIVE or CUSTODY_UNKNOWN:park_unknown()
  stock_close()
if __name__=="__main__":
 try: main()
 except BaseException:
  if ACTIVE or CUSTODY_UNKNOWN:park_unknown()
  print("HUB_LL_FIXTURE_COMPILE_REFUSED phase="+(phase if PHASE=="stock" else PHASE),flush=True)
  sys.exit(1)
