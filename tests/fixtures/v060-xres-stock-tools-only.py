#!/usr/bin/env python3
# Read-only stock compiler and X11 surface diagnostic. No package, body,
# object/link, target execution, installation, artifact or attestation.
import hashlib,json,os,re,selectors,stat,struct,subprocess,sys,time
REPO="brucerry/embedded-linux-diagnostic-hub"
REPO_ID="1405501450"
REF="refs/heads/ci/v060-xres-stock-tools-only-20261225"
FROZEN="25940ec4a53b9fc16b681b75ffb31ee156298476"
FROZEN_TREE="4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
C_REL="tests/fixtures/appimage-offline-x11-owner.c"
C_BYTES=8841
C_SHA="e2253b7081d5a96bc4b640ef340824e2fe30eb4c840cffeef9359fa7b66f331c"
C_GIT="1e2b7417189fc1ef744db1d4d4d72884fd2e6a48"
ENV={"PATH":"/usr/bin:/bin","LC_ALL":"C","LANG":"C","HOME":"/nonexistent"}
END=None
ACTIVE=False
phase="source-boundary"
class Refused(Exception):pass
def need(x):
 if not x:raise Refused()
def sha(b):return hashlib.sha256(b).hexdigest()
def stamp(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def clean(fd):return not any(k.startswith("system.posix_acl") or k=="security.capability" for k in os.listxattr(fd))
def remain(limit=None):
 if limit is None:limit=END
 need(limit is not None);v=min(limit,END)-time.monotonic();need(v>0);return v
def run(argv,cap,seconds=10,stdin=None,cwd="/",env=ENV,allow_missing=False):
 # Direct known child only; bounded concurrent stdout/stderr, no shell/signals.
 global ACTIVE
 need(not ACTIVE and type(cap) is int and 0<cap<=4*1024**2 and
      type(seconds) is int and 0<seconds<=45 and type(argv) in (tuple,list) and
      bool(argv) and all(type(v) is str and "\0" not in v for v in argv) and argv[0].startswith("/"))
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
 if allow_missing and code==1:
  need(len(argv)==3 and argv[0]=="/usr/bin/dpkg-query" and argv[1]=="-S" and
       not buf[0] and bytes(buf[1])==("dpkg-query: no path found matching pattern "+argv[2]+"\n").encode("ascii"))
  return None
 need(code==0 and not buf[1]);return bytes(buf[0])

def c_source(path):
 a=os.lstat(path);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and a.st_size==C_BYTES and a.st_uid==os.getuid() and not a.st_mode&0o7022 and os.path.realpath(path,strict=True)==path)
 fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:
  need(stamp(os.fstat(fd))==stamp(a) and clean(fd))
  raw=os.pread(fd,C_BYTES,0);need(len(raw)==C_BYTES and os.pread(fd,1,C_BYTES)==b"" and sha(raw)==C_SHA and
      hashlib.sha1(("blob %d\0"%C_BYTES).encode()+raw,usedforsecurity=False).hexdigest()==C_GIT and stamp(os.fstat(fd))==stamp(os.lstat(path))==stamp(a))
 finally:os.close(fd)
 return stamp(a)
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
  try:f=os.open(q,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
  except OSError:raise
  except BaseException:park_unknown()
  try:
   st=os.fstat(f)
   need(stat.S_ISREG(st.st_mode) and s_protected(st) and 0<st.st_size<=cap and stamp(st)==stamp(os.lstat(q)) and clean(f))
   raw=s_raw(f,st.st_size);need(stamp(os.fstat(f))==stamp(os.lstat(q))==stamp(st) and clean(f))
   S_HELD[q]=(f,stamp(st),st.st_size,sha(raw),hashlib.md5(raw,usedforsecurity=False).hexdigest())
  except BaseException:
   try:os.close(f)
   except BaseException:park_unknown()
   raise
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
def s_native_closure(paths):
 todo=[s_owned(p) for p in paths];seen=set()
 while todo:
  q=todo.pop()
  if q in seen:continue
  need(len(seen)<96);seen.add(q);e=s_elf(q)
  if e["interpreter"]:todo.append(s_owned(e["interpreter"]))
  for name in e["needed"]:
   p=S_LIB+"/"+name;need(os.path.lexists(p));todo.append(s_owned(p))
 return sorted(seen)
def s_meta_line(argv):
 b=run(argv,4096);need(b.endswith(b"\n") and b.count(b"\n")==1)
 return b[:-1].decode("ascii")
def s_gcc_path(value,expected):
 if "/" not in value:
  need(value in ("as","ld","collect2"));value="/usr/bin/"+value
 else:need(value.startswith("/") and re.fullmatch(r"/[A-Za-z0-9_+./~-]+",value) is not None);value=os.path.normpath(value)
 q=s_owned(value);need(q==s_owned(expected));return q
def s_dep_output(b):
 need(type(b) is bytes and 0<len(b)<=262144 and b.endswith(b"\n") and b"\0" not in b)
 v=b.replace(b"\\\n",b" ").decode("ascii")
 need(v.startswith("HUB_STOCK:") and "\\" not in v)
 paths=v[len("HUB_STOCK:"):].split()
 need(1<=len(paths)<=256 and len(paths)==len(set(paths)));return paths
def stock_header_closure(paths):
 need(type(paths) in (tuple,list) and 1<=len(paths)<=256 and len(paths)==len(set(paths)))
 found=set()
 for p in paths:
  need(type(p) is str and (p.startswith("/usr/include/") or p.startswith(S_GCC+"/include/") or p.startswith(S_GCC+"/include-fixed/")))
  q=s_owned(p,2*1024**2);found.add(q)
 if S_READY:need(found<=S_HEADERS)
 return {"count":len(found),"sha256":sha(("\n".join(sorted(found))+"\n").encode("ascii"))}
def stock_recheck():
 for p,(q,a) in S_ALIAS.items():need(s_path(p)==(q,a))
 for q,(f,ident,n,digest,md) in S_HELD.items():need(stamp(os.fstat(f))==stamp(os.lstat(q))==ident and clean(f) and sha(s_raw(f,n))==digest and stamp(os.fstat(f))==stamp(os.lstat(q))==ident and clean(f))
def stock_manifest():
 need(S_READY and bool(S_HEADERS))
 rows=[]
 for q in sorted(S_HELD):
  f,ident,n,digest,md=S_HELD[q];owner=S_OWNER.get(q)
  rows.append({"path":q,"bytes":n,"sha256":digest,"md5":md,"owner":owner[0] if owner else None,"owner_path":owner[1] if owner else None})
 value={"schema":1,"trust":"protected-current-hosted-stock-local-md5","files":rows,"native":[{"path":q,**S_ELF[q]} for q in sorted(S_ELF)],"stock_headers":sorted(S_HEADERS),"packages":[S_PACKAGES[p] for p in sorted(S_PACKAGES) if S_PACKAGES[p]["name"]==p]}
 raw=json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(",",":"),allow_nan=False).encode("ascii")
 need(len(raw)<=262144);return {"bytes":len(raw),"sha256":sha(raw),"record":value}
def stock_close():
 while S_HELD:
  q=next(iter(S_HELD));f=S_HELD.pop(q)[0];os.close(f)
def stock_preflight():
 global phase,S_READY
 phase="stock-protection"
 need(not S_READY and not S_HELD and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid() and not any(k.startswith("LD_") or k in ("CPATH","C_INCLUDE_PATH","CPLUS_INCLUDE_PATH","OBJC_INCLUDE_PATH","GCC_EXEC_PREFIX","COMPILER_PATH","LIBRARY_PATH") for k in os.environ) and not os.path.lexists("/etc/ld.so.preload"))
 # Bootstrap query binary via the fixed installed dpkg checksum file before use.
 q=s_bind(S_QUERY,2*1024**2);need(q==S_QUERY)
 md=s_md5("dpkg","amd64");need(md.get("usr/bin/dpkg-query")==S_HELD[q][4]);S_OWNER[q]=("dpkg","/usr/bin/dpkg-query");s_package("dpkg")
 phase="stock-packages"
 osrelease=s_data(s_owned("/etc/os-release",16384));need(os.uname().machine=="x86_64" and osrelease.endswith(b"\n"))
 osrows=osrelease.decode("ascii").splitlines();need(sum(x in ("ID=ubuntu","ID=\"ubuntu\"") for x in osrows)==1 and sum(x in ("VERSION_ID=22.04","VERSION_ID=\"22.04\"") for x in osrows)==1)
 for p in sorted(S_REQUIRED):s_package(p)
 phase="stock-tools"
 cc=s_owned("/usr/bin/cc");need(cc in ("/usr/bin/gcc-11","/usr/bin/x86_64-linux-gnu-gcc-11"))
 aspath=s_owned("/usr/bin/as");ld=s_owned("/usr/bin/ld");cc1=s_owned(S_GCC+"/cc1");collect=s_owned(S_GCC+"/collect2")
 plugin=s_owned(S_GCC+"/liblto_plugin.so");wrapper=s_owned(S_GCC+"/lto-wrapper")
 deb=s_owned("/usr/bin/dpkg-deb");reader=s_owned("/usr/bin/readelf");need(deb=="/usr/bin/dpkg-deb" and reader in ("/usr/bin/readelf","/usr/bin/x86_64-linux-gnu-readelf"))
 need(aspath=="/usr/bin/x86_64-linux-gnu-as" and ld in ("/usr/bin/x86_64-linux-gnu-ld","/usr/bin/x86_64-linux-gnu-ld.bfd"))
 native_paths=[q,cc,aspath,ld,cc1,collect,plugin,wrapper,deb,reader,S_LIB+"/libX11.so",S_LIB+"/libXext.so",S_LIB+"/libc.so.6",S_LIB+"/libgcc_s.so.1"]
 native=s_native_closure(native_paths)
 phase="stock-gcc-metadata"
 need(s_meta_line(("/usr/bin/cc","-dumpmachine"))=="x86_64-linux-gnu" and re.fullmatch(r"11(?:\.\d+){1,2}",s_meta_line(("/usr/bin/cc","-dumpfullversion"))) is not None)
 for role,p in (("cc1",cc1),("collect2",collect),("as",aspath),("ld",ld),("lto-wrapper",wrapper)):
  s_gcc_path(s_meta_line(("/usr/bin/cc","-print-prog-name="+role)),p)
 files={"liblto_plugin.so":plugin,"crt1.o":S_LIB+"/crt1.o","Scrt1.o":S_LIB+"/Scrt1.o","crti.o":S_LIB+"/crti.o","crtn.o":S_LIB+"/crtn.o","crtbegin.o":S_GCC+"/crtbegin.o","crtbeginS.o":S_GCC+"/crtbeginS.o","crtend.o":S_GCC+"/crtend.o","crtendS.o":S_GCC+"/crtendS.o","libgcc.a":S_GCC+"/libgcc.a","libgcc_s.so":S_GCC+"/libgcc_s.so","libc.so":S_LIB+"/libc.so","libc_nonshared.a":S_LIB+"/libc_nonshared.a","libX11.so":S_LIB+"/libX11.so","libXext.so":S_LIB+"/libXext.so"}
 for name,p in files.items():s_gcc_path(s_meta_line(("/usr/bin/cc","-print-file-name="+name)),p)
 phase="stock-header-dependencies"
 header=b"#define _GNU_SOURCE\n#include <X11/Xatom.h>\n#include <X11/Xlib.h>\n#include <X11/Xfuncproto.h>\n#include <sys/types.h>\n#include <errno.h>\n#include <limits.h>\n#include <signal.h>\n#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n#include <sys/stat.h>\n#include <sys/socket.h>\n#include <unistd.h>\n"
 rr,ww=os.pipe2(os.O_CLOEXEC)
 try:
  need(os.write(ww,header)==len(header));os.close(ww);ww=None
  deps=s_dep_output(run(("/usr/bin/cc","-std=c11","-M","-MT","HUB_STOCK","-x","c","-"),262144,stdin=rr))
 finally:
  if ww is not None:os.close(ww)
  os.close(rr)
 deps=[p for p in deps if p not in ("-","<stdin>")]
 report=stock_header_closure(deps);S_HEADERS.update(s_path(p)[0] for p in deps)
 explicit_headers=("/usr/include/X11/extensions/XResproto.h","/usr/include/X11/extensions/Xext.h")
 S_HEADERS.update(s_owned(p,2*1024**2) for p in explicit_headers)
 S_READY=True;stock_recheck()
 return {"host":"ubuntu-22.04-x64","compiler":cc,"native_count":len(native),"stock_header_count":report["count"],"stock_header_sha256":report["sha256"],"explicit_protected_headers":list(explicit_headers),"stock_files":len(S_HELD),"packages":[S_PACKAGES[p] for p in sorted(S_PACKAGES) if S_PACKAGES[p]["name"]==p],"trust":"protected-stock-current-image-and-local-md5-not-independent-package-signature","compiled":False}


def outer_identity():
 need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules)
 need(os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid() and os.uname().machine=="x86_64")
 need(not any(k.startswith("LD_") or k in ("COMPILER_PATH","GCC_EXEC_PREFIX","CPATH","C_INCLUDE_PATH","CPLUS_INCLUDE_PATH","LIBRARY_PATH") for k in os.environ) and not os.path.lexists("/etc/ld.so.preload"))
 need(os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64")
 need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")==REPO_ID and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_EVENT_NAME")=="push")
 commit=os.environ.get("GITHUB_SHA","");tree=os.environ.get("HUB_XRES_SOURCE_TREE","");src_manifest=os.environ.get("HUB_XRES_SOURCE_MANIFEST_SHA256","");runid=os.environ.get("GITHUB_RUN_ID","")
 need(re.fullmatch(r"[0-9a-f]{40}",commit) and re.fullmatch(r"[0-9a-f]{40}",tree) and re.fullmatch(r"[0-9a-f]{64}",src_manifest) and re.fullmatch(r"[1-9][0-9]{0,19}",runid))
 cwd=os.getcwd();need(os.environ.get("GITHUB_WORKSPACE")==cwd and os.path.realpath(cwd,strict=True)==cwd)
 return cwd,commit,tree,src_manifest,runid
def stage_location():
 temp=os.environ.get("RUNNER_TEMP","");need(temp.startswith("/") and os.path.realpath(temp,strict=True)==temp)
 ts=os.lstat(temp);need(stat.S_ISDIR(ts.st_mode) and ts.st_uid==os.getuid() and not ts.st_mode&0o022)
 return temp+"/"+STAGEDIR
def open_stage(path):
 a=os.lstat(path);need(stat.S_ISDIR(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and stat.S_IMODE(a.st_mode)==0o700 and os.path.realpath(path,strict=True)==path)
 fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:need(stamp(os.fstat(fd))==stamp(a) and clean(fd))
 except BaseException:os.close(fd);raise
 return fd
# Stock tools only: finite diagnostic classes. No admission of candidates.
STAGEDIR="hub-xres-stock-tools-only"
SLOTS=("query","cc","as","ld","cc1","collect2","plugin","wrapper",
       "dpkg-deb","readelf","x11","xext","libc","libgcc")
CLASS=("custody","alias","owner","package","checksum","strict-owned","elf","bound","readback")
CANDS=("bfd","opcodes")
CAND_NAMES={"bfd":"libbfd-2.38-system.so","opcodes":"libopcodes-2.38-system.so"}
ROOTS=(
 ("query",S_QUERY,(S_QUERY,)),
 ("cc","/usr/bin/cc",("/usr/bin/gcc-11","/usr/bin/x86_64-linux-gnu-gcc-11")),
 ("as","/usr/bin/as",("/usr/bin/x86_64-linux-gnu-as",)),
 ("ld","/usr/bin/ld",("/usr/bin/x86_64-linux-gnu-ld","/usr/bin/x86_64-linux-gnu-ld.bfd")),
 ("cc1",S_GCC+"/cc1",None),("collect2",S_GCC+"/collect2",None),
 ("plugin",S_GCC+"/liblto_plugin.so",None),("wrapper",S_GCC+"/lto-wrapper",None),
 ("dpkg-deb","/usr/bin/dpkg-deb",("/usr/bin/dpkg-deb",)),
 ("readelf","/usr/bin/readelf",("/usr/bin/readelf","/usr/bin/x86_64-linux-gnu-readelf")),
 ("x11",S_LIB+"/libX11.so",None),("xext",S_LIB+"/libXext.so",None),
 ("libc",S_LIB+"/libc.so.6",None),("libgcc",S_LIB+"/libgcc_s.so.1",None))
# Original preflight's protected query, OS and required package prefix verbatim.
def prefix():
 global phase
 phase="stock-protection"
 need(not S_READY and not S_HELD and os.getuid()==os.geteuid()!=0 and os.getgid()==os.getegid() and not any(k.startswith("LD_") or k in ("CPATH","C_INCLUDE_PATH","CPLUS_INCLUDE_PATH","OBJC_INCLUDE_PATH","GCC_EXEC_PREFIX","COMPILER_PATH","LIBRARY_PATH") for k in os.environ) and not os.path.lexists("/etc/ld.so.preload"))
 q=s_bind(S_QUERY,2*1024**2);need(q==S_QUERY)
 md=s_md5("dpkg","amd64");need(md.get("usr/bin/dpkg-query")==S_HELD[q][4]);S_OWNER[q]=("dpkg","/usr/bin/dpkg-query");s_package("dpkg")
 phase="stock-packages"
 osrelease=s_data(s_owned("/etc/os-release",16384));need(os.uname().machine=="x86_64" and osrelease.endswith(b"\n"))
 osrows=osrelease.decode("ascii").splitlines();need(sum(x in ("ID=ubuntu","ID=\"ubuntu\"") for x in osrows)==1 and sum(x in ("VERSION_ID=22.04","VERSION_ID=\"22.04\"") for x in osrows)==1)
 for p in sorted(S_REQUIRED):s_package(p)
def park_unknown():
 print("HUB_XRES_STOCK_TOOLS_CUSTODY_UNKNOWN",flush=True)
 while True:time.sleep(1)
def snapshot():
 need(not ACTIVE)
 return tuple(dict(d) for d in (S_HELD,S_ALIAS,S_OWNER,S_META,S_PACKAGES,S_ELF))
def restore(old):
 if ACTIVE:park_unknown()
 # A failed attempt may have appended newly held files/cache rows. Retire
 # only newly acquired known descriptors, never invalidate prior custody.
 try:
  need(all(S_HELD.get(k)==v for k,v in old[0].items()))
  for q in tuple(S_HELD):
   if q not in old[0]:
    f=S_HELD[q][0];os.close(f);del S_HELD[q]
  for d,b in zip((S_HELD,S_ALIAS,S_OWNER,S_META,S_PACKAGES,S_ELF),old):
   d.clear();d.update(b)
 except BaseException:park_unknown()
 need(not ACTIVE)
def observe(path,aliases=None):
 remain();old=snapshot();why="custody"
 try:
  q=s_bind(path)
  if aliases is not None:
   why="alias";need(q in aliases)
  if q not in S_OWNER:
   why="owner";owner,dbpath=s_owner_name(q)
   why="package";meta=s_package(owner)
   why="checksum";md=s_md5(owner,meta["arch"]);need(dbpath[1:] in md and md[dbpath[1:]]==S_HELD[q][4])
   S_OWNER[q]=(owner,dbpath)
  why="strict-owned";need(s_owned(path)==q)
  why="elf";e=s_elf(q)
  why="bound";need(len(e["needed"])<=32)
  why="readback";need(s_data(q) is not None);remain()
  return "pass",q,e
 except BaseException:
  restore(old);remain();return why,None,None
def candidate(slot):
 # Only after observed actual allowlisted ELF edge and old refusal. No old
 # S_ROLES change and no broader trusted closure. Inspect one exact known
 # official libbinutils basename as data, verify owner, version, checksum.
 remain();old=snapshot();why="custody";result=None
 try:
  path=S_LIB+"/"+CAND_NAMES[slot];q=s_bind(path);need(q==path)
  why="owner"
  b=run((S_QUERY,"-S",q),4096);m=re.fullmatch(rb"(libbinutils(?::amd64)?): (/[^\n]+)\n",b)
  need(m is not None and m[2].decode("ascii")==q and "libbinutils" not in S_ROLES)
  owner=m[1].decode("ascii")
  why="package";meta=s_package(owner);bn=s_package("binutils-x86-64-linux-gnu");bc=s_package("binutils-common")
  need(meta["arch"]==bn["arch"]==bc["arch"]=="amd64" and meta["version"]==bn["version"]==bc["version"])
  why="checksum";md=s_md5(owner,meta["arch"]);need(q[1:] in md and md[q[1:]]==S_HELD[q][4])
  why="elf";e=s_elf(q);need(len(e["needed"])<=32)
  why="readback";need(s_data(q) is not None);remain();result="pass"
 except BaseException:result=why
 # Deliberately retire even successful candidate observation, with no
 # addition to the old admissible owner cache or actual traversal.
 restore(old);remain();return result
def collect_roots():
 need(tuple(x[0] for x in ROOTS)==SLOTS)
 direct={};cache={};edge_observed={k:set() for k in CANDS};allnodes=set();closures={}
 for slot,path,aliases in ROOTS:
  row=observe(path,aliases);direct[slot]=row;cache[path]=row
 # Same actual rooted ELF graph, but each reached refused branch is recorded
 # and not traversed. Diagnostic only; full original closure tested separately.
 for slot,path,_ in ROOTS:
  state,q,e=direct[slot]
  if state!="pass":
   closures[slot]={"state":"notReached","nodes":0,"edges":0,"failures":{k:0 for k in CLASS}}
   continue
  todo=[q];seen=set();count=0;bad={k:0 for k in CLASS};limited=False
  while todo:
   remain();at=todo.pop()
   if at in seen:continue
   if len(seen)>=96:
    limited=True;break
   seen.add(at);allnodes.add(at);ee=S_ELF[at]
   edges=[]
   if ee["interpreter"]:edges.append(ee["interpreter"])
   for name in ee["needed"]:
    p=S_LIB+"/"+name;edges.append(p)
    for k,n in CAND_NAMES.items():
     if name==n:edge_observed[k].add((at,p))
   for p in edges:
    if count>=2048:
     limited=True;break
    count+=1
    if p not in cache:
     if not os.path.lexists(p):cache[p]=("custody",None,None)
     else:cache[p]=observe(p)
    reason,child,_=cache[p]
    if reason=="pass":todo.append(child)
    else:bad[reason]+=1
   if limited:break
  if limited:bad["bound"]+=1
  closures[slot]={"state":"pass" if not any(bad.values()) else "refused","nodes":len(seen),"edges":count,"failures":bad}
 # Candidate checks only after genuine admitted source ELF edge. The old
 # role remains refused. A failed candidate is never followed or admitted.
 candidates={}
 for k in CANDS:
  found=bool(edge_observed[k]);p=S_LIB+"/"+CAND_NAMES[k]
  old_refused=found and p in cache and cache[p][0]=="owner"
  result=candidate(k) if old_refused else "notReached"
  candidates[k]={"edge_observed":found,"old_owner_refusal":old_refused,"state":result}
 shared="notReached"
 if all(x[0]=="pass" for x in direct.values()) and all(x["state"]=="pass" for x in closures.values()):
  if len(allnodes)>96:shared="refused"
  else:
   old=snapshot()
   try:
    paths=[direct[k][1] if k not in ("x11","xext","libc","libgcc") else p for k,p,_ in ROOTS]
    need(set(s_native_closure(paths))==allnodes)
    shared="pass"
   except BaseException:
    restore(old);shared="refused"
   remain()
 return {"direct":{k:direct[k][0] for k in SLOTS},"closures":closures,
         "candidates":candidates,"shared_old_gate":shared}
def canonical(record):
 return json.dumps(record,ensure_ascii=True,sort_keys=True,separators=(",",":"),allow_nan=False).encode("ascii")
def finite_bytes(identity,record):
 _,commit,tree,src_manifest,runid=identity
 return canonical({"schema":1,"identity":[commit,tree,src_manifest,runid],"result":record})+b"\n"
def validate(record):
 need(type(record) is dict and set(record)=={"direct","closures","candidates","shared_old_gate"})
 d=record["direct"];c=record["closures"];a=record["candidates"]
 need(type(d) is type(c) is type(a) is dict and set(d)==set(c)==set(SLOTS) and set(a)==set(CANDS))
 for k in SLOTS:
  need(d[k] in ("pass",)+CLASS);v=c[k]
  need(type(v) is dict and set(v)=={"state","nodes","edges","failures"} and type(v["nodes"]) is type(v["edges"]) is int and 0<=v["nodes"]<=96 and 0<=v["edges"]<=2048)
  bad=v["failures"];need(type(bad) is dict and set(bad)==set(CLASS) and all(type(n) is int and 0<=n<=2049 for n in bad.values()) and sum(bad.values())<=v["edges"]+1)
  if d[k]!="pass":need(v["state"]=="notReached" and v["nodes"]==v["edges"]==sum(bad.values())==0)
  else:need(v["nodes"]>=1 and v["state"]==("refused" if sum(bad.values()) else "pass"))
 for k in CANDS:
  v=a[k];need(type(v) is dict and set(v)=={"edge_observed","old_owner_refusal","state"} and type(v["edge_observed"]) is type(v["old_owner_refusal"]) is bool and (not v["old_owner_refusal"] or v["edge_observed"]))
  need(v["state"] in (("pass",)+CLASS if v["old_owner_refusal"] else ("notReached",)))
 all_ok=all(d[k]=="pass" and c[k]["state"]=="pass" for k in SLOTS)
 need(record["shared_old_gate"] in (("pass","refused") if all_ok else ("notReached",)))
 return record
def read_record(identity,stage):
 fd=open_stage(stage)
 try:
  before=stamp(os.fstat(fd));need(sorted(os.listdir(fd))==["status"])
  named=os.stat("status",dir_fd=fd,follow_symlinks=False)
  need(stat.S_ISREG(named.st_mode) and stat.S_IMODE(named.st_mode)==0o400 and named.st_uid==os.getuid() and named.st_gid==os.getgid() and named.st_nlink==1 and 0<named.st_size<=16384)
  f=os.open("status",os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC,dir_fd=fd)
  try:
   need(stamp(os.fstat(f))==stamp(named) and clean(f))
   raw=os.pread(f,named.st_size,0);need(len(raw)==named.st_size and os.pread(f,1,named.st_size)==b"" and stamp(os.fstat(f))==stamp(os.stat("status",dir_fd=fd,follow_symlinks=False))==stamp(named) and clean(f))
  finally:os.close(f)
  need(stamp(os.fstat(fd))==stamp(os.lstat(stage))==before and clean(fd) and sorted(os.listdir(fd))==["status"])
 finally:os.close(fd)
 v=json.loads(raw);need(type(v) is dict and set(v)=={"schema","identity","result"} and type(v["schema"]) is int and v["schema"]==1)
 row=validate(v["result"]);need(raw==finite_bytes(identity,row));return row
def write_record(identity,stage,record):
 raw=finite_bytes(identity,validate(record));need(len(raw)<=16384)
 fd=open_stage(stage)
 try:
  need(os.listdir(fd)==[])
  f=os.open("status",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600,dir_fd=fd)
  try:
   a=os.fstat(f);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and stat.S_IMODE(a.st_mode)==0o600 and a.st_size==0 and clean(f))
   need(os.write(f,raw)==len(raw));os.fsync(f);os.fchmod(f,0o400);os.fsync(f)
   b=os.fstat(f);need((a.st_dev,a.st_ino)==(b.st_dev,b.st_ino) and b.st_size==len(raw) and stat.S_IMODE(b.st_mode)==0o400 and stamp(b)==stamp(os.stat("status",dir_fd=fd,follow_symlinks=False)) and clean(f))
  finally:os.close(f)
  need(sorted(os.listdir(fd))==["status"] and stamp(os.fstat(fd))==stamp(os.lstat(stage)) and clean(fd));os.fsync(fd)
 finally:os.close(fd)
 need(read_record(identity,stage)==record)
def collect(identity,stage):
 global END,phase
 os.umask(0o077);os.mkdir(stage,0o700)
 fd=open_stage(stage)
 try:need(os.listdir(fd)==[])
 finally:os.close(fd)
 cpath=identity[0]+"/"+C_REL;END=time.monotonic()+240
 try:
  phase="source-boundary";cstamp=c_source(cpath);prefix();phase="stock-tools"
  record=collect_roots()
  stock_recheck();need(c_source(cpath)==cstamp);remain()
 finally:
  if ACTIVE:park_unknown()
  try:stock_close()
  except BaseException:park_unknown()
 need(not S_HELD and not ACTIVE);remain()
 write_record(identity,stage,record);remain()
 print("HUB_XRES_STOCK_TOOLS_ONLY_OBSERVATION_OK",flush=True)
def main():
 identity=outer_identity();stage=stage_location()
 if len(sys.argv)==1:collect(identity,stage);return
 need(len(sys.argv)==4 and sys.argv[1]=="--check")
 mode,key=sys.argv[2:];r=read_record(identity,stage)
 if mode=="direct" and key in SLOTS:need(r["direct"][key]=="pass")
 elif mode=="closure" and key in SLOTS:need(r["closures"][key]["state"]=="pass")
 elif mode=="direct-class" and key in CLASS:need(key not in r["direct"].values())
 elif mode=="edge-class" and key in CLASS:need(not any(v["failures"][key] for v in r["closures"].values()))
 elif mode=="candidate-absent" and key in CANDS:need(not r["candidates"][key]["edge_observed"])
 elif mode=="candidate-old-owner" and key in CANDS:
  v=r["candidates"][key];need(not v["edge_observed"] or v["old_owner_refusal"])
 elif mode=="candidate-stock" and key in CANDS:
  v=r["candidates"][key];need(not v["edge_observed"] or v["state"]=="pass")
 elif mode=="old" and key=="shared":need(r["shared_old_gate"]=="pass")
 else:need(False)
if __name__=="__main__":
 try:main()
 except BaseException:raise SystemExit(1)
