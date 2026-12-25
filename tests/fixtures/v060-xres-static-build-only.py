#!/usr/bin/env python3
# Dormant single hosted static XRes helper build. No installation or target run.
# Public provenance digest subjects only; no artifact upload by this controller.
import fcntl,hashlib,json,os,re,selectors,ssl,stat,struct,subprocess,sys,time,urllib.request
from datetime import datetime,timezone
OWNER_HOSTED_XRES_BUILD_APPROVED=True
REPO="brucerry/embedded-linux-diagnostic-hub"
REPO_ID="1405501450"
REF="refs/heads/ci/v060-xres-static-helper-encrypted-provenance-v1-20261225"
ORIGINAL_HELPER_SHA="f595234e904fc00dd34416523b07cf53000aa8a2ff2794a1ab240450c4b8734d"
FROZEN="25940ec4a53b9fc16b681b75ffb31ee156298476"
FROZEN_TREE="4f59db3c83e58009c4d5c0c2b70ae149ddb7e5a9"
C_REL="tests/fixtures/appimage-offline-x11-owner.c"
C_BYTES=8841
C_SHA="e2253b7081d5a96bc4b640ef340824e2fe30eb4c840cffeef9359fa7b66f331c"
C_GIT="1e2b7417189fc1ef744db1d4d4d72884fd2e6a48"
URL="https://archive.ubuntu.com/ubuntu/pool/main/libx/libxres/libxres-dev_1.2.1-1_amd64.deb"
SZ=8538
SHA="243aab37301edf729dd9ffd1df0fef697b9daeecee148dd44af468d21e2fb39f"
HEADER="usr/include/X11/extensions/XRes.h"
ARCHIVE="usr/lib/x86_64-linux-gnu/libXRes.a"
HEADER_PIN=(2633,"b35400d3f5437eb6175479f564534c875504b49f7b8e6d9538595f57a5b376db")
ARCHIVE_PIN=(10596,"f78f36d0a908f725dea37dc04bd1ca9f785f63b77e577153286ac7ad598b702a")
REQUIRED=("XResQueryExtension","XResQueryVersion","XResQueryClientIds","XResGetClientPid","XResClientIdsDestroy")
# Public metadata pins from already independently verified exact retained signed
# snapshots (not actual signature replay on this runner). No index fetch here.
SIGNED_AUTHORITY={"signer":"F6ECB3762474EDA9D21B7022871920D1991BC93C",
 "base_index":{"bytes":1394768,"sha256":"37cb57f1554cbfa71c5a29ee9ffee18a9a8c1782bb0568e0874b7ff4ce8f9c11","inrelease_sha256":"c14060cd8c6d625874dfcb9523a35a395bf4865c28b6b6a82569ef326fe92dc6","signed_cleartext_sha256":"6883c1cb0fcfeefc2ad2e99746fcbb28cf8b2df66ce49904765d883dbf94a1ca"},
 "updates_index":{"bytes":4134096,"sha256":"b8c9d4d646d23db91eac405d00cf4d59b339067986cf2aeb52e73d2b1e079104","inrelease_sha256":"78c6d9f85788f69d764ed9bf7760d82a93a54b75409a81ad00d79c5afcefab37","signed_cleartext_sha256":"6b221bed1d4d025b48f9ae71cad85445f9e80c2094c96d52c0ca063ff74bfb59","signed_date":"2026-12-24T03:17:02+00:00"},
 "security_index":{"bytes":3855436,"sha256":"0f689bcce2321000231845c6fa6461d69de18908be5e32f11baf2ae2381d87a5","inrelease_sha256":"352ef44a6beaa6478c884490eb790390b44d9048203dffd53e577e163c179b68","signed_cleartext_sha256":"48de7da4cdaaeb1525c09508695867664e750a0c1fe9801f42cb5f432fe20ffb","signed_date":"2026-12-24T03:14:35+00:00"},
 "package":"libxres-dev","version":"2:1.2.1-1","architecture":"amd64",
 "prior_signed_verification":True,"prior_current_pockets_target_absent":True,"reverified_this_job":False,
 "network_latest_claim":False}
ENV={"PATH":"/usr/bin:/bin","LC_ALL":"C","LANG":"C","HOME":"/nonexistent"}
PHASE="authorization"
phase="stock-initial"
END=None
ACTIVE=False
CUSTODY_UNKNOWN=False
NETWORK_PENDING=False
BODY_CALL_ENTERED=False
COMPILE_CALL_ENTERED=False
STATUS_IDENTITY=None
STATUS_PATH=None
MILESTONES=("stock-preflight","body-pinned","selected-inputs","actual-header","link-zero","helper-verified","subjects-verified","complete")
COMPLETED=[]
STOCK_PHASES=("stock-initial","stock-protection","stock-packages","stock-tools","stock-binutils-private-edge","stock-gcc-metadata","stock-header-dependencies","stock-final-rechecks")
FAILURE_PHASES=("authorization",)+STOCK_PHASES+("signed-body-request","signed-body-stage","signed-body-framing","control-data-selection","selected-input-stage",
 "actual-header-input-custody","actual-header-dep-child","actual-header-dep-grammar","actual-header-paths","actual-header-occurrences","actual-header-stock-paths","actual-header-stock-subset","actual-header-readback",
 "single-frozen-c-compile-link","helper-structural-readback","original-helper-digest","manifest-and-subject-readback","subject-output")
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
def ascii_printable(b):
 need(all(32<=v<=126 for v in b));return b.decode("ascii")
def num_field(b,base,cap,blank=False):
 v=b.strip(b" ")
 if not v:
  need(blank);return 0
 need(re.fullmatch(rb"[0-9]+" if base==10 else rb"[0-7]+",v) is not None)
 n=int(v,base);need(n<=cap);return n
def cfield(b):
 i=b.find(b"\0")
 if i>=0:
  need(not any(b[i:]));b=b[:i]
 return ascii_printable(b)
def octal_field(b,cap,blank=False):
 need(re.fullmatch(rb" *[0-7]+[\x00 ]*",b) is not None or blank and not any(v not in (0,32) for v in b))
 t=b.strip(b" \0");n=int(t,8) if t else 0
 need(n<=cap);return n
def ar_rows(raw,limit,outer):
 need(type(raw) is bytes and raw.startswith(b"!<arch>\n") and 8<len(raw)<=128*1024)
 pos=8;rows=[]
 while pos<len(raw):
  need(len(rows)<limit and pos+60<=len(raw));h=raw[pos:pos+60]
  need(h[58:60]==b"\x60\n")
  name=ascii_printable(h[:16].rstrip(b" "));need(bool(name))
  special=not outer and name in ("/","//")
  mt=num_field(h[16:28],10,2**63-1,True)
  uid=num_field(h[28:34],10,2**32-1,special)
  gid=num_field(h[34:40],10,2**32-1,special)
  mode=num_field(h[40:48],8,0xffff,special)
  n=num_field(h[48:58],10,128*1024)
  need(n>0 and uid==gid==0 and not mode&0o7000)
  if not special:need(mode in (0o644,0o100644))
  a=pos+60;end=a+n;need(end<=len(raw))
  rows.append((pos,name,mode,raw[a:end]))
  pos=end
  if n&1:need(pos<len(raw) and raw[pos:pos+1]==b"\n");pos+=1
 need(pos==len(raw) and bool(rows));return rows
def deb_parts(raw):
 rows=ar_rows(raw,3,True);need(len(rows)==3)
 names=[n[:-1] if n.endswith("/") else n for _,n,_,_ in rows]
 need(names[0]=="debian-binary" and rows[0][3]==b"2.0\n")
 need(tuple(names[1:])==("control.tar.zst","data.tar.zst"))
 return names,rows
# Pure physical Zstd frame guard and independent content-checksum verifier.
# Requires existing fail-closed need(ok) from the parent data-only parser.
# RFC 8878 sections 3.1.1, 3.1.1.1 and 3.1.1.2; XXH64 seed 0.
# This is not a decompressor. Never execute or materialize any package member.
ZSTD_INPUT_CAP=8538
ZSTD_OUTPUT_CAP=1024*1024
ZSTD_WINDOW_CAP=128*1024**2
ZSTD_BLOCK_CAP=128*1024
def zstd_physical(data,cap):
 need(type(data) is bytes and 8<=len(data)<=ZSTD_INPUT_CAP and
      type(cap) is int and 0<cap<=ZSTD_OUTPUT_CAP and data[:4]==b"\x28\xb5\x2f\xfd")
 d=data[4];need(not d&0x1b) # unused/reserved bits and dictionary ID flag must be zero
 single=bool(d&0x20);has_checksum=bool(d&4);fcs_flag=d>>6;at=5
 if single:window=None
 else:
  need(at<len(data));wd=data[at];at+=1
  base=1<<(10+(wd>>3));window=base+(base//8)*(wd&7)
  need(0<window<=ZSTD_WINDOW_CAP)
 fcs_n=(1 if single else 0) if fcs_flag==0 else (2,4,8)[fcs_flag-1]
 need(at+fcs_n<=len(data))
 fcs=int.from_bytes(data[at:at+fcs_n],"little") if fcs_n else None;at+=fcs_n
 if fcs_n==2:fcs+=256
 if fcs is not None:need(0<fcs<=cap)
 if single:window=fcs
 need(type(window) is int and 0<window<=ZSTD_WINDOW_CAP)
 max_block=min(window,ZSTD_BLOCK_CAP)
 blocks=0;known_output=0
 while True:
  need(at+3<=len(data));hdr=int.from_bytes(data[at:at+3],"little");at+=3
  last=bool(hdr&1);kind=(hdr>>1)&3;size=hdr>>3;blocks+=1
  need(blocks<=len(data)//3 and kind!=3 and 0<=size<=max_block)
  if kind==0:
   extent=size;known_output+=size
  elif kind==1:
   need(size>0);extent=1;known_output+=size
  else:
   need(size>0);extent=size
  need(known_output<=cap and (fcs is None or known_output<=fcs) and at+extent<=len(data))
  at+=extent
  if last:break
 if has_checksum:
  need(at+4==len(data));checksum32=int.from_bytes(data[at:at+4],"little");at+=4
 else:checksum32=None
 need(at==len(data) and blocks>0)
 return {"content_size":fcs,"checksum32":checksum32,"window":window,
         "block_count":blocks,"compressed_bytes":len(data),"known_output_min":known_output}

XXH_MASK=(1<<64)-1
XXH_P1=0x9e3779b185ebca87
XXH_P2=0xc2b2ae3d27d4eb4f
XXH_P3=0x165667b19e3779f9
XXH_P4=0x85ebca77c2b2ae63
XXH_P5=0x27d4eb2f165667c5
def xxh_rot64(x,n):
 x&=XXH_MASK
 return ((x<<n)|(x>>(64-n)))&XXH_MASK
def xxh_round64(acc,lane):
 return (xxh_rot64((acc+lane*XXH_P2)&XXH_MASK,31)*XXH_P1)&XXH_MASK
def xxh64_seed_zero(data):
 need(type(data) is bytes and len(data)<=ZSTD_OUTPUT_CAP)
 n=len(data);at=0
 if n>=32:
  v=[(XXH_P1+XXH_P2)&XXH_MASK,XXH_P2,0,(-XXH_P1)&XXH_MASK]
  while at+32<=n:
   for i in range(4):
    v[i]=xxh_round64(v[i],int.from_bytes(data[at:at+8],"little"));at+=8
  h=sum(xxh_rot64(v[i],rot) for i,rot in enumerate((1,7,12,18)))&XXH_MASK
  for lane in v:
   h^=xxh_round64(0,lane);h=(h*XXH_P1+XXH_P4)&XXH_MASK
 else:h=XXH_P5
 h=(h+n)&XXH_MASK
 while at+8<=n:
  h^=xxh_round64(0,int.from_bytes(data[at:at+8],"little"));at+=8
  h=(xxh_rot64(h,27)*XXH_P1+XXH_P4)&XXH_MASK
 if at+4<=n:
  h^=(int.from_bytes(data[at:at+4],"little")*XXH_P1)&XXH_MASK;at+=4
  h=(xxh_rot64(h,23)*XXH_P2+XXH_P3)&XXH_MASK
 while at<n:
  h^=(data[at]*XXH_P5)&XXH_MASK;at+=1
  h=(xxh_rot64(h,11)*XXH_P1)&XXH_MASK
 h^=h>>33;h=(h*XXH_P2)&XXH_MASK
 h^=h>>29;h=(h*XXH_P3)&XXH_MASK
 h^=h>>32
 return h&XXH_MASK

def zstd_output_check(record,decoded,cap):
 need(type(record) is dict and set(record)=={"content_size","checksum32","window","block_count","compressed_bytes","known_output_min"} and
      type(decoded) is bytes and type(cap) is int and 0<cap<=ZSTD_OUTPUT_CAP and
      0<len(decoded)<=cap and len(decoded)%512==0)
 need(type(record["known_output_min"]) is int and 0<=record["known_output_min"]<=len(decoded))
 fcs=record["content_size"];need(fcs is None or type(fcs) is int and fcs==len(decoded))
 check=record["checksum32"]
 if check is not None:
  need(type(check) is int and 0<=check<=0xffffffff and xxh64_seed_zero(decoded)&0xffffffff==check)
 return True
def normalized(name,kind):
 if name=="./" and kind=="dir":return "."
 if name.startswith("./"):name=name[2:]
 if kind=="dir" and name.endswith("/"):name=name[:-1]
 need(0<len(name)<=512 and not name.startswith("/") and not name.endswith("/") and all(p not in ("",".","..") for p in name.split("/")))
 need(name.isascii() and all(32<c<127 for c in map(ord,name)))
 return name
# The sole observed nonselected documentation link, checked lexically only.
DOC_LINK="usr/share/doc/libxres-dev/changelog.Debian.gz"
DOC_ROOT=("usr","share","doc")
def ignored_doc_link(name,kind,mode,uid,gid,size,target):
 need(name==DOC_LINK and kind=="link" and mode==0o777 and uid==gid==0 and size==0)
 need(type(target) is str and 1<=len(target)<=100 and target.isascii() and not target.startswith("/") and not target.endswith("/"))
 parts=target.split("/");need(len(parts)<=32 and ".." in parts and all(p==".." or p not in ("",".") and re.fullmatch(r"[A-Za-z0-9_.+~-]+",p) is not None for p in parts))
 resolved=name.split("/")[:-1]
 need(tuple(resolved[:3])==DOC_ROOT)
 for p in parts:
  if p=="..":
   need(len(resolved)>len(DOC_ROOT));resolved.pop()
  else:resolved.append(p)
 need(tuple(resolved[:3])==DOC_ROOT and len(resolved)>len(DOC_ROOT) and "/".join(resolved)!=name)
 # No filesystem resolution, following, extraction or use of this ignored target.
 return True
def selected_ancestors(rows):
 ancestors=set()
 for p in (HEADER,ARCHIVE):
  parts=p.split("/")
  for i in range(1,len(parts)):ancestors.add("/".join(parts[:i]))
 need(all(p in rows and rows[p][0]=="dir" and rows[p][4]=="" for p in ancestors))
def tar_rows(raw,cap,control):
 need(type(raw) is bytes and 1024<=len(raw)<=cap and len(raw)%512==0)
 pos=0;rows={};total=0;ended=False
 while pos<len(raw):
  h=raw[pos:pos+512];need(len(h)==512)
  if not any(h):
   need(len(raw)-pos>=1024 and not any(raw[pos:]));ended=True;break
  need(total<128);total+=1
  checksum=octal_field(h[148:156],1<<20);need(checksum==sum(h[:148])+8*32+sum(h[156:]))
  magic=h[257:265];need(magic in (b"ustar\0"+b"00",b"ustar  \0"))
  name=cfield(h[:100])
  if magic==b"ustar\0"+b"00":
   prefix=cfield(h[345:500]);need(not any(h[500:512]))
   if prefix:name=prefix+"/"+name
  else:
   octal_field(h[345:357],2**63-1,True);octal_field(h[357:369],2**63-1,True)
   need(octal_field(h[369:381],2**63-1,True)==0 and not any(v not in (0,32) for v in h[381:512]))
  mode=octal_field(h[100:108],0o7777);uid=octal_field(h[108:116],2**32-1);gid=octal_field(h[116:124],2**32-1)
  size=octal_field(h[124:136],128*1024);octal_field(h[136:148],2**63-1)
  need(uid==gid==0 and not mode&0o7000)
  uname=cfield(h[265:297]);gname=cfield(h[297:329]);need(uname in ("","root") and gname in ("","root"))
  need(octal_field(h[329:337],2**32-1,True)==octal_field(h[337:345],2**32-1,True)==0)
  typ=h[156:157];need(typ in (b"0",b"\0",b"5",b"2"))
  kind="file" if typ in (b"0",b"\0") else "dir" if typ==b"5" else "link"
  name=normalized(name,kind);link=cfield(h[157:257])
  need(name not in rows and (name!="." or kind=="dir"))
  if control:need(kind in ("file","dir"))
  if kind=="link":
   need(size==0 and bool(link))
   if not control and name==DOC_LINK:need(ignored_doc_link(name,kind,mode,uid,gid,size,link))
   else:normalized(link,"file")
  else:need(link=="" and (kind=="file" or size==0))
  start=pos+512;end=start+size;nextpos=(end+511)//512*512;need(nextpos<=len(raw) and not any(raw[end:nextpos]))
  rows[name]=(kind,mode,uid,gid,link,raw[start:end]);pos=nextpos
 need(ended and bool(rows));return rows
def control_stanza(b):
 need(0<len(b)<=32768 and b.endswith(b"\n") and b"\0" not in b and b"\r" not in b)
 fields={};current=None;ended=False
 for line in b.decode("utf-8","strict").split("\n"):
  if not line:ended=True;continue
  need(not ended)
  if line.startswith((" ","\t")):
   need(current is not None);fields[current]+="\n"+line;continue
  m=re.fullmatch(r"([A-Za-z0-9-]+):[ \t]*(.*)",line);need(m is not None and m[1] not in fields)
  current=m[1];fields[current]=m[2]
 want={"Package":"libxres-dev","Version":"2:1.2.1-1","Architecture":"amd64","Depends":"libxres1 (= 2:1.2.1-1), libx11-dev, libxext-dev, x11proto-dev"}
 need(all(fields.get(k)==v for k,v in want.items()));return want
def file_content(rows,name,selected=True):
 need(name in rows);kind,mode,uid,gid,link,data=rows[name]
 need(kind=="file" and uid==gid==0 and link=="" and 0<len(data)<=128*1024)
 if selected:need(mode==0o644)
 return data
def string_at(table,idx):
 need(0<=idx<len(table));end=table.find(b"\0",idx);need(end>=idx and end-idx<=512)
 return ascii_printable(table[idx:end])
def object_elf(data):
 need(len(data)>=64 and data[:7]==b"\x7fELF\x02\x01\x01" and data[7] in (0,3) and not any(data[8:16]))
 e=struct.unpack_from("<HHIQQQIHHHHHH",data,16)
 et,em,ev,entry,phoff,shoff,flags,ehsz,phentsz,phnum,shentsz,shnum,shstr=e
 need((et,em,ev,entry,phoff,flags,ehsz,phentsz,phnum,shentsz)==(1,62,1,0,0,0,64,0,0,64) and 2<=shnum<=256 and 0<shstr<shnum and shoff>=64 and shoff+64*shnum<=len(data))
 secs=[struct.unpack_from("<IIQQQQIIQQ",data,shoff+i*64) for i in range(shnum)]
 need(not any(secs[0]))
 for j,s in enumerate(secs[1:],1):
  n,t,f,a,off,size,link,info,al,ents=s
  need(a==0 and link<shnum and (al==0 or al&(al-1)==0) and (t==8 or off+size<=len(data)))
  if t!=8 and size:need(off>=64 and (al<2 or off%al==0))
 def region(i,t):
  s=secs[i];need(s[1]==t and s[4]+s[5]<=len(data) and s[5]>0)
  return data[s[4]:s[4]+s[5]]
 st=region(shstr,3);need(st[0]==0 and st[-1]==0)
 names=[string_at(st,s[0]) for s in secs]
 need(not any(n.startswith(".gnu.lto") for n in names))
 sym=[i for i,s in enumerate(secs) if s[1]==2];need(len(sym)==1)
 s=secs[sym[0]];need(s[9]==24 and s[5]%24==0 and 1<=s[5]//24<=4096 and s[6]>0 and s[7]<=s[5]//24)
 syms=region(sym[0],2);strtab=region(s[6],3);need(strtab[0]==0 and strtab[-1]==0 and not any(syms[:24]))
 defs=[]
 for i in range(1,len(syms)//24):
  n,info,other,ndx,value,size=struct.unpack_from("<IBBHQQ",syms,24*i);name=string_at(strtab,n)
  if name in REQUIRED and ndx!=0:
   need(info>>4==1 and info&15==2 and other&3==0 and 0<ndx<shnum and secs[ndx][1]==1 and secs[ndx][2]&4 and 0<size<=secs[ndx][5] and value<=secs[ndx][5]-size)
   defs.append(name)
 need(len(defs)==len(set(defs)));return defs
def archive_parse(raw):
 rows=ar_rows(raw,66,False);need(rows[0][1]=="/")
 symdata=rows[0][3];need(len(symdata)>=8)
 count=struct.unpack_from(">I",symdata)[0];need(1<=count<=4096 and 4+4*count<len(symdata))
 offsets=struct.unpack_from(">"+"I"*count,symdata,4);pos=4+4*count;names=[]
 for _ in range(count):
  end=symdata.find(b"\0",pos);need(pos<end<=pos+512);names.append(ascii_printable(symdata[pos:end]));pos=end+1
 need(len(symdata)-pos<=1 and not any(symdata[pos:]))
 long={}
 i=1
 if len(rows)>1 and rows[1][1]=="//":
  table=rows[1][3];pos=0
  while pos<len(table):
   if table[pos:]==b"\n":break
   e=table.find(b"/\n",pos);need(pos<e<=pos+255);long[pos]=ascii_printable(table[pos:e]);pos=e+2
  need(bool(long));i=2
 need(1<=len(rows)-i<=64)
 objs=[];byoff={};seen=set();defs={}
 for off,rawname,mode,data in rows[i:]:
  if re.fullmatch(r"/[0-9]+",rawname):
   k=int(rawname[1:]);need(k in long);name=long[k]
  else:name=rawname[:-1] if rawname.endswith("/") else rawname
  need(re.fullmatch(r"[A-Za-z0-9_+.-]{1,255}\.o",name) is not None and name not in seen)
  seen.add(name);byoff[off]=name
  found=object_elf(data)
  for s in found:need(s not in defs);defs[s]=name
  objs.append({"name":name,"bytes":len(data),"sha256":sha(data),"elf64_x86_64_rel":True})
 need(set(defs)==set(REQUIRED) and all(x in byoff for x in offsets))
 for k in REQUIRED:
  found=[byoff[off] for off,n in zip(offsets,names) if n==k];need(found==[defs[k]])
 return {"objects":objs,"required_defined":defs,"index_count":count}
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

def freshness():
 now=datetime.now(timezone.utc)
 for key in ("updates_index","security_index"):
  age=(now-datetime.fromisoformat(SIGNED_AUTHORITY[key]["signed_date"])).total_seconds()
  need(0<age<7*86400)
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
def one_body():
 global PHASE,NETWORK_PENDING,BODY_CALL_ENTERED
 PHASE="signed-body-request";freshness();network_end=min(END,time.monotonic()+30);remain(network_end)
 # Ordinary managed default HTTPS CA/proxy policy, no direct override or auth
 # fallback. Exactly one request; high-level HTTP message EOF + signed SHA.
 opener=urllib.request.build_opener(NoRedirect(),urllib.request.HTTPSHandler(context=ssl.create_default_context()))
 req=urllib.request.Request(URL,headers={"Accept-Encoding":"identity","User-Agent":"Hub-v060-xres-build-only"},method="GET")
 BODY_CALL_ENTERED=True;NETWORK_PENDING=True
 response=opener.open(req,timeout=10)
 try:
  need(response.status==200 and response.geturl()==URL)
  fields=list(response.headers.raw_items());need(len(fields)<=64 and sum(len(k)+len(v) for k,v in fields)<=16384)
  need(response.headers.get_all("Content-Length")==[str(SZ)] and not response.headers.get_all("Transfer-Encoding") and
       not response.headers.get_all("Location") and response.headers.get_all("Content-Encoding") in (None,["identity"]))
  raw=response.read(SZ+1);need(len(raw)==SZ and response.read(1)==b"" and sha(raw)==SHA);remain(network_end)
 finally:
  try:response.close();need(response.closed)
  except BaseException:park_unknown()
  NETWORK_PENDING=False
 need(response.closed);freshness();remain(network_end);return raw
def own_read(path,size,digest,mode=None):
 a=os.lstat(path);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and a.st_size==size and
       (mode is None or stat.S_IMODE(a.st_mode)==mode) and not a.st_mode&0o7022 and os.path.realpath(path,strict=True)==path)
 fd=known_open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
 try:
  need(stamp(os.fstat(fd))==stamp(a) and clean(fd))
  b=bytearray();at=0
  while at<size:
   remain();v=os.pread(fd,min(1048576,size-at),at);need(0<len(v)<=size-at);b.extend(v);at+=len(v)
  need(os.pread(fd,1,size)==b"" and sha(b)==digest and stamp(os.fstat(fd))==stamp(os.lstat(path))==stamp(a) and clean(fd))
 finally:known_close(fd)
 return bytes(b)
def private_write(path,data,mode=0o400):
 need(type(data) is bytes and mode==0o400 and 0<len(data)<=2*1024**2)
 fd=known_open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600)
 try:
  a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and a.st_size==0 and stat.S_IMODE(a.st_mode)==0o600 and clean(fd))
  at=0
  while at<len(data):
   remain();n=os.write(fd,data[at:]);need(0<n<=len(data)-at);at+=n
  os.fsync(fd);os.fchmod(fd,mode);os.fsync(fd)
  b=os.fstat(fd);need((b.st_dev,b.st_ino)==(a.st_dev,a.st_ino) and b.st_size==len(data) and stamp(b)==stamp(os.lstat(path)) and stat.S_IMODE(b.st_mode)==mode)
 finally:known_close(fd)
 need(own_read(path,len(data),sha(data),mode)==data and stamp(os.lstat(path))==stamp(b))
def verify_stage_dir(path,names):
 a=os.lstat(path);need(stat.S_ISDIR(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and stat.S_IMODE(a.st_mode)==0o700 and os.path.realpath(path,strict=True)==path)
 f=known_open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:need(stamp(os.fstat(f))==stamp(a) and clean(f) and sorted(os.listdir(f))==sorted(names) and stamp(os.fstat(f))==stamp(os.lstat(path))==stamp(a))
 finally:known_close(f)
def fresh_dir(path):
 os.mkdir(path,0o700);verify_stage_dir(path,[])
def held_body(fd,path,initial,raw):
 need(stamp(os.fstat(fd))==stamp(os.lstat(path))==initial and clean(fd))
 b=os.pread(fd,SZ,0);need(len(b)==SZ and b==raw and sha(b)==SHA and os.pread(fd,1,SZ)==b"" and stamp(os.fstat(fd))==stamp(os.lstat(path))==initial and clean(fd))
def select_inputs(raw,path):
 global PHASE
 PHASE="signed-body-framing";names,rows=deb_parts(raw)
 cframe=zstd_physical(rows[1][3],128*1024);dframe=zstd_physical(rows[2][3],1024*1024)
 initial=stamp(os.lstat(path));fd=known_open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
 try:
  PHASE="control-data-selection";held_body(fd,path,initial,raw);need(os.lseek(fd,0,os.SEEK_SET)==0)
  ctar=run(("/usr/bin/dpkg-deb","--ctrl-tarfile","-"),128*1024,10,stdin=fd)
  zstd_output_check(cframe,ctar,128*1024);held_body(fd,path,initial,raw)
  cr=tar_rows(ctar,128*1024,True);control=control_stanza(file_content(cr,"control",False))
  need(os.lseek(fd,0,os.SEEK_SET)==0)
  dtar=run(("/usr/bin/dpkg-deb","--fsys-tarfile","-"),1024*1024,10,stdin=fd)
  zstd_output_check(dframe,dtar,1024*1024);held_body(fd,path,initial,raw)
  dr=tar_rows(dtar,1024*1024,False)
  selected_ancestors(dr);need(DOC_LINK in dr);dk,dm,du,dg,dl,dd=dr[DOC_LINK]
  need(ignored_doc_link(DOC_LINK,dk,dm,du,dg,len(dd),dl))
  h=file_content(dr,HEADER);a=file_content(dr,ARCHIVE)
  need((len(h),sha(h))==HEADER_PIN and (len(a),sha(a))==ARCHIVE_PIN and b"\0" not in h)
  h.decode("utf-8","strict");need(all(re.search(rb"\b"+n.encode()+rb"\b",h) is not None for n in REQUIRED))
  if "md5sums" in cr:
   md=file_content(cr,"md5sums",False);need(md.endswith(b"\n"));got={}
   for line in md[:-1].split(b"\n"):
    m=re.fullmatch(rb"([a-f0-9]{32}) [ *]([ -~]+)",line);need(m is not None)
    p=normalized(m[2].decode("ascii"),"file");need(p not in got);got[p]=m[1].decode()
   for name,data in ((HEADER,h),(ARCHIVE,a)):need(got.get(name)==hashlib.md5(data,usedforsecurity=False).hexdigest())
  inner=archive_parse(a)
  need(len(inner["objects"])==1 and inner["objects"][0]["name"]=="XRes.o" and inner["objects"][0]["bytes"]==10184 and inner["required_defined"]=={n:"XRes.o" for n in REQUIRED})
  held_body(fd,path,initial,raw);need(own_read(path,SZ,SHA,0o400)==raw)
 finally:
  if ACTIVE:
   print("HUB_XRES_STOCK_DECODER_RETIREMENT_UNKNOWN",flush=True)
   while True:time.sleep(1)
  known_close(fd)
 return h,a,{"package":control,"raw_bytes":SZ,"raw_sha256":SHA,"data_frame":dframe,"control_frame":cframe,
             "header":{"bytes":len(h),"sha256":sha(h)},"archive":{"bytes":len(a),"sha256":sha(a)},"static_archive":inner}
def c_source(path):
 a=os.lstat(path);need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and a.st_size==C_BYTES and a.st_uid==os.getuid() and not a.st_mode&0o7022 and os.path.realpath(path,strict=True)==path)
 fd=known_open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:
  need(stamp(os.fstat(fd))==stamp(a) and clean(fd))
  raw=os.pread(fd,C_BYTES,0);need(len(raw)==C_BYTES and os.pread(fd,1,C_BYTES)==b"" and sha(raw)==C_SHA and
      hashlib.sha1(("blob %d\0"%C_BYTES).encode()+raw,usedforsecurity=False).hexdigest()==C_GIT and stamp(os.fstat(fd))==stamp(os.lstat(path))==stamp(a))
 finally:known_close(fd)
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
 global PHASE
 need(type(paths) in (tuple,list) and 1<=len(paths)<=256 and len(paths)==len(set(paths)))
 found=set()
 for p in paths:
  need(type(p) is str and (p.startswith("/usr/include/") or p.startswith(S_GCC+"/include/") or p.startswith(S_GCC+"/include-fixed/")))
  q=s_owned(p,2*1024**2);found.add(q)
 if S_READY:
  PHASE="actual-header-stock-subset";need(found<=S_HEADERS)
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
 value={"schema":1,"trust":"protected-current-hosted-stock-local-md5","files":rows,"native":[{"path":q,**S_ELF[q]} for q in sorted(S_ELF)],"stock_headers":sorted(S_HEADERS),"packages":[S_PACKAGES[p] for p in sorted(S_PACKAGES) if S_PACKAGES[p]["name"]==p],"scoped_binutils_edges":[{"source":source,"needed":name} for source,name in sorted(S_BINUTILS_EDGES)]}
 raw=json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(",",":"),allow_nan=False).encode("ascii")
 need(len(raw)<=262144);return {"bytes":len(raw),"sha256":sha(raw),"record":value}
def stock_close():
 while S_HELD:
  q=next(iter(S_HELD));f=S_HELD.pop(q)[0];known_close(f)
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
 rr,ww=known_pipe2(os.O_CLOEXEC)
 try:
  need(os.write(ww,header)==len(header));known_close(ww);ww=None
  deps=s_dep_output(run(("/usr/bin/cc","-std=c11","-Wall","-Wextra","-Werror","-O2","-M","-MT","HUB_STOCK","-x","c","-"),262144,stdin=rr))
 finally:
  if ww is not None:known_close(ww)
  known_close(rr)
 deps=[p for p in deps if p not in ("-","<stdin>")]
 report=stock_header_closure(deps);S_HEADERS.update(s_path(p)[0] for p in deps)
 explicit_headers=("/usr/include/X11/extensions/XResproto.h","/usr/include/X11/extensions/Xext.h")
 S_HEADERS.update(s_owned(p,2*1024**2) for p in explicit_headers)
 S_READY=True;stock_recheck()
 return {"host":"ubuntu-22.04-x64","compiler":cc,"native_count":len(native),"stock_header_count":report["count"],"stock_header_sha256":report["sha256"],"explicit_protected_headers":list(explicit_headers),"stock_files":len(S_HELD),"packages":[S_PACKAGES[p] for p in sorted(S_PACKAGES) if S_PACKAGES[p]["name"]==p],"trust":"protected-stock-current-image-and-local-md5-not-independent-package-signature","compiled":False}
def helper_metadata(path):
 h=run(("/usr/bin/readelf","-hW",path),32768).decode("ascii","strict")
 need(re.search(r"(?m)^\s*Class:\s+ELF64\s*$",h) is not None and
      re.search(r"(?m)^\s*Machine:\s+Advanced Micro Devices X86-64\s*$",h) is not None and
      re.search(r"(?m)^\s*Type:\s+(?:DYN|EXEC)\b",h) is not None)
 d=run(("/usr/bin/readelf","-dW",path),65536).decode("ascii","strict")
 need(re.search(r"\((?:RPATH|RUNPATH|AUDIT|DEPAUDIT|FILTER|AUXILIARY|TEXTREL)\)",d) is None)
 needed=re.findall(r"\(NEEDED\).*?\[(.*?)\]",d)
 need(len(needed)==len(set(needed)) and set(needed)<={"libX11.so.6","libXext.so.6","libc.so.6"} and {"libX11.so.6","libc.so.6"}<=set(needed))
 p=run(("/usr/bin/readelf","-lW",path),65536).decode("ascii","strict")
 stack=[line.split() for line in p.splitlines() if line.strip().startswith("GNU_STACK ")]
 need(len(stack)==1 and len(stack[0])>=7 and stack[0][-2] in ("RW","R"))
 symbols=run(("/usr/bin/readelf","-sW",path),1024*1024).decode("ascii","strict")
 defs={k:0 for k in REQUIRED};versioned=set()
 for line in symbols.splitlines():
  m=re.fullmatch(r"\s*[0-9]+:\s+[0-9a-fA-F]+\s+([0-9]+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+\([0-9]+\))?\s*",line)
  if m is None:continue
  size,typ,bind,visibility,ndx,name=m.groups()
  if name in defs and ndx!="UND":
   need(typ=="FUNC" and bind=="GLOBAL" and visibility=="DEFAULT" and ndx.isdecimal() and int(ndx)>0 and int(size)>0)
   defs[name]+=1
  if ndx=="UND" and "@" in name:
   need(re.fullmatch(r"[A-Za-z0-9_.$@+-]{1,256}",name) is not None);versioned.add(name)
 need(all(x==1 for x in defs.values()) and len(versioned)<=1024 and any("@GLIBC_" in x for x in versioned))
 return {"elf64_x64":True,"needed":needed,"static_definitions":sorted(defs),"imported_versioned_symbols":sorted(versioned),
         "non_executable_stack":True,"no_rpath_runpath_audit_filter":True,"header_sha256":sha(h.encode()),"dynamic_sha256":sha(d.encode())}
def helper_read(path):
 a=os.lstat(path);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and 0<a.st_size<=4*1024**2 and stat.S_IMODE(a.st_mode)==0o700 and os.path.realpath(path,strict=True)==path)
 fd=known_open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:
  need(stamp(os.fstat(fd))==stamp(a) and clean(fd));b=bytearray()
  while len(b)<a.st_size:
   remain();v=os.pread(fd,min(1048576,a.st_size-len(b)),len(b));need(v);b.extend(v)
  need(os.pread(fd,1,a.st_size)==b"" and stamp(os.fstat(fd))==stamp(os.lstat(path))==stamp(a) and clean(fd))
 finally:known_close(fd)
 return stamp(a),len(b),sha(b)
def main():
 global END,PHASE,phase,COMPILE_CALL_ENTERED,STATUS_IDENTITY,STATUS_PATH
 need(OWNER_HOSTED_XRES_BUILD_APPROVED is True and len(sys.argv)==1)
 need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules)
 need(os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid() and os.uname().machine=="x86_64")
 need(not any(k.startswith("LD_") or k in ("COMPILER_PATH","GCC_EXEC_PREFIX","CPATH","C_INCLUDE_PATH","CPLUS_INCLUDE_PATH","LIBRARY_PATH") for k in os.environ) and not os.path.lexists("/etc/ld.so.preload"))
 need(os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64")
 need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")==REPO_ID and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_EVENT_NAME")=="push")
 commit=os.environ.get("GITHUB_SHA","");tree=os.environ.get("HUB_XRES_SOURCE_TREE","");src_manifest=os.environ.get("HUB_XRES_SOURCE_MANIFEST_SHA256","");runid=os.environ.get("GITHUB_RUN_ID","")
 need(re.fullmatch(r"[0-9a-f]{40}",commit) and re.fullmatch(r"[0-9a-f]{40}",tree) and re.fullmatch(r"[0-9a-f]{64}",src_manifest) and re.fullmatch(r"[1-9][0-9]{0,19}",runid))
 cwd=os.getcwd();need(os.environ.get("GITHUB_WORKSPACE")==cwd and os.path.realpath(cwd,strict=True)==cwd)
 cpath=cwd+"/"+C_REL
 END=time.monotonic()+240
 STATUS_IDENTITY=(commit,tree,src_manifest,runid);STATUS_PATH=prepare_status_dir();remain()
 PHASE="source-and-stock-preflight";cstamp=c_source(cpath)
 preflight_report=stock_preflight();phase="stock-final-rechecks"
 # The ordinary stock Python interpreter is protected current-image data;
 # this is not an independent signed or loaded-module attestation.
 py=s_bind("/usr/bin/python3",16*1024**2)
 need(os.path.realpath(sys.executable,strict=True)==py==os.path.realpath("/proc/self/exe",strict=True))
 stock_recheck();need(c_source(cpath)==cstamp);remain()
 mark("stock-preflight");print("HUB_XRES_STATIC_STOCK_PREFLIGHT_OK",flush=True)
 # Only now is the single fixed official public body request permitted.
 raw=one_body();mark("body-pinned");print("HUB_XRES_STATIC_PUBLIC_BODY_PIN_OK",flush=True)
 PHASE="signed-body-stage"
 temp=os.environ.get("RUNNER_TEMP","");need(temp.startswith("/") and os.path.realpath(temp,strict=True)==temp)
 ts=os.lstat(temp);need(stat.S_ISDIR(ts.st_mode) and ts.st_uid==os.getuid() and not ts.st_mode&0o022)
 stage=temp+"/hub-xres-static-build"
 os.umask(0o077);fresh_dir(stage);fresh_dir(stage+"/tmp")
 bodypath=stage+"/source.deb";private_write(bodypath,raw)
 stock_recheck();h,a,inputs=select_inputs(raw,bodypath);stock_recheck();mark("selected-inputs")
 PHASE="selected-input-stage"
 xres=stage+"/xres";fresh_dir(xres)
 for rel in ("usr","usr/include","usr/include/X11","usr/include/X11/extensions","usr/lib","usr/lib/x86_64-linux-gnu"):
  fresh_dir(xres+"/"+rel)
 hpath=xres+"/"+HEADER;apath=xres+"/"+ARCHIVE
 private_write(hpath,h);private_write(apath,a)
 PHASE="actual-header-input-custody"
 need(c_source(cpath)==cstamp and own_read(hpath,*HEADER_PIN,0o400)==h and own_read(apath,*ARCHIVE_PIN,0o400)==a)
 PHASE="actual-header-dep-child"
 dep_raw=run(("/usr/bin/cc","-std=c11","-Wall","-Wextra","-Werror","-O2","-I",xres+"/usr/include","-M","-MT","HUB_STOCK",C_REL),262144,15,cwd=cwd)
 PHASE="actual-header-dep-grammar"
 deps=s_dep_output(dep_raw);stock_paths=[];seen_c=0;seen_header=0
 PHASE="actual-header-paths"
 for path in deps:
  resolved=os.path.realpath(os.path.join(cwd,path),strict=True) if not os.path.isabs(path) else os.path.realpath(path,strict=True)
  if resolved==cpath:seen_c+=1;continue
  if resolved==hpath:seen_header+=1;continue
  need(os.path.isabs(path) and not resolved.startswith(stage+"/"));stock_paths.append(path)
 PHASE="actual-header-occurrences";need(seen_c==seen_header==1)
 PHASE="actual-header-stock-paths";actual_header_report=stock_header_closure(stock_paths)
 PHASE="actual-header-readback";stock_recheck();remain();mark("actual-header")
 PHASE="single-frozen-c-compile-link"
 helper=stage+"/offline-x11-owner";need(not os.path.lexists(helper) and os.listdir(stage+"/tmp")==[])
 argv=("/usr/bin/cc","-std=c11","-Wall","-Wextra","-Werror","-O2","-I",xres+"/usr/include",C_REL,apath,"-o",helper,"-lXext","-lX11")
 child_env={**ENV,"TMPDIR":stage+"/tmp"}
 COMPILE_CALL_ENTERED=True;need(run(argv,65536,45,cwd=cwd,env=child_env)==b"");mark("link-zero")
 PHASE="helper-structural-readback"
 initial,n,digest=helper_read(helper);metadata=helper_metadata(helper)
 need(helper_read(helper)==(initial,n,digest) and os.listdir(stage+"/tmp")==[] and c_source(cpath)==cstamp and
      own_read(hpath,*HEADER_PIN,0o400)==h and own_read(apath,*ARCHIVE_PIN,0o400)==a and own_read(bodypath,SZ,SHA,0o400)==raw)
 stock_recheck();PHASE="original-helper-digest";need(digest==ORIGINAL_HELPER_SHA);mark("helper-verified")
 PHASE="manifest-and-subject-readback"
 report={"schema":1,"kind":"hub-xres-static-helper-build-only","repository":REPO,"repositoryId":REPO_ID,"ref":REF,
         "frozenParent":FROZEN,"frozenTree":FROZEN_TREE,"sourceCommit":commit,"sourceTree":tree,
         "sourceManifestSHA256":src_manifest,"runId":runid,"runAttempt":"1",
         "frozen_c":{"path":C_REL,"bytes":C_BYTES,"sha256":C_SHA,"git":C_GIT},
         "signed_authority":SIGNED_AUTHORITY,"inputs":inputs,"stock_preflight":preflight_report,"actual_header_closure":actual_header_report,"stock":stock_manifest(),
         "original_command":["/usr/bin/cc","-std=c11","-Wall","-Wextra","-Werror","-O2","-I","xres/usr/include",C_REL,"xres/"+ARCHIVE,"-o","offline-x11-owner","-lXext","-lX11"],
         "helper":{"name":"offline-x11-owner","bytes":n,"sha256":digest,**metadata},
         "stock_trust":"ordinary protected installed hosted image; local installed checksum consistency; no loaded-library attestation","protected_python_current_image":py,
         "public_body_GETs":1,"compiler_link_invocations":1,"target_executed":False,"package_installed":False,
         "original_subject":{"sourceCommit":"ccc4a64ecdb5806f3348f7c04d60684545a65f2c","runId":"51800244556","runAttempt":"1","helperSHA256":ORIGINAL_HELPER_SHA,"manifestSHA256":"82dfd94c4f35b782462af4f39409824ce37ea3f18845ea339d2b66a0fa9b129c"},
         "binary_handoff":False,"releaseAcceptance":False}
 manifest=json.dumps(report,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False).encode("ascii")+b"\n"
 need(0<len(manifest)<=1024*1024)
 mpath=stage+"/build-manifest.json";private_write(mpath,manifest);md=sha(manifest)
 need(helper_read(helper)==(initial,n,digest) and own_read(mpath,len(manifest),md,0o400)==manifest)
 verify_stage_dir(stage,["tmp","source.deb","xres","offline-x11-owner","build-manifest.json"])
 stock_recheck();stock_close();remain();mark("subjects-verified")
 PHASE="subject-output"
 # Only finite digest metadata in the runner output channel; no artifact data.
 out=os.environ.get("GITHUB_OUTPUT","");need(out.startswith(temp+"/") and os.path.realpath(out,strict=True)==out)
 of=known_open(out,os.O_WRONLY|os.O_APPEND|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:
  st=os.fstat(of);need(stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1)
  payload=("helper_sha256="+digest+"\nmanifest_sha256="+md+"\n").encode("ascii")
  need(os.write(of,payload)==len(payload));os.fsync(of)
 finally:known_close(of)
 remain();print("HUB_XRES_STATIC_BUILD_ONLY_OK",flush=True);mark("complete");PHASE="complete"
# Private finite terminal status only. This is not an artifact or GitHub
# output. Readback performs no body request, package query, or compilation.
STATUS_NAME="hub-xres-static-status"
def status_runtime_identity():
 need(OWNER_HOSTED_XRES_BUILD_APPROVED is True)
 need(sys.flags.isolated==sys.flags.no_site==1 and sys.dont_write_bytecode and "site" not in sys.modules)
 need(os.getuid()==os.geteuid()>0 and os.getgid()==os.getegid() and os.uname().machine=="x86_64")
 need(not any(k.startswith("LD_") or k in ("COMPILER_PATH","GCC_EXEC_PREFIX","CPATH","C_INCLUDE_PATH","CPLUS_INCLUDE_PATH","LIBRARY_PATH") for k in os.environ) and not os.path.lexists("/etc/ld.so.preload"))
 need(os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64")
 need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REPOSITORY_ID")==REPO_ID and os.environ.get("GITHUB_REF")==REF and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_EVENT_NAME")=="push")
 commit=os.environ.get("GITHUB_SHA","");tree=os.environ.get("HUB_XRES_SOURCE_TREE","");src_manifest=os.environ.get("HUB_XRES_SOURCE_MANIFEST_SHA256","");runid=os.environ.get("GITHUB_RUN_ID","")
 need(re.fullmatch(r"[0-9a-f]{40}",commit) and re.fullmatch(r"[0-9a-f]{40}",tree) and re.fullmatch(r"[0-9a-f]{64}",src_manifest) and re.fullmatch(r"[1-9][0-9]{0,19}",runid))
 cwd=os.getcwd();need(os.environ.get("GITHUB_WORKSPACE")==cwd and os.path.realpath(cwd,strict=True)==cwd)
 return commit,tree,src_manifest,runid
def status_location():
 temp=os.environ.get("RUNNER_TEMP","");need(temp.startswith("/") and os.path.realpath(temp,strict=True)==temp)
 ts=os.lstat(temp);need(stat.S_ISDIR(ts.st_mode) and ts.st_uid==os.getuid() and not ts.st_mode&0o022)
 return temp+"/"+STATUS_NAME
def open_status_dir(path):
 a=os.lstat(path);need(stat.S_ISDIR(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and stat.S_IMODE(a.st_mode)==0o700 and os.path.realpath(path,strict=True)==path)
 fd=known_open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
 try:need(stamp(os.fstat(fd))==stamp(a) and clean(fd))
 except BaseException:known_close(fd);raise
 return fd
def prepare_status_dir():
 need(STATUS_IDENTITY==status_runtime_identity())
 path=status_location();os.mkdir(path,0o700)
 f=open_status_dir(path)
 try:need(os.listdir(f)==[])
 finally:known_close(f)
 return path
def status_bytes(identity,record):
 return json.dumps({"schema":1,"identity":list(identity),"record":record},ensure_ascii=True,sort_keys=True,separators=(",",":"),allow_nan=False).encode("ascii")+b"\n"
def validate_status(record):
 need(type(record) is dict and set(record)=={"outcome","phase","milestones","body_entered","compile_entered"})
 out=record["outcome"];label=record["phase"];done=record["milestones"];body=record["body_entered"];cc=record["compile_entered"]
 need(type(done) is list and len(done)<=len(MILESTONES) and done==list(MILESTONES[:len(done)]) and type(body) is type(cc) is bool)
 need(not body or "stock-preflight" in done);need("body-pinned" not in done or body)
 need(not cc or "actual-header" in done);need("link-zero" not in done or cc)
 if out=="complete":need(label=="complete" and done==list(MILESTONES) and body and cc)
 else:
  need(out=="refused" and label in FAILURE_PHASES and "complete" not in done)
  if label=="authorization" or label in STOCK_PHASES:expected=0
  elif label=="signed-body-request":expected=1
  elif label in ("signed-body-stage","signed-body-framing","control-data-selection"):expected=2
  elif label=="selected-input-stage" or label.startswith("actual-header-"):expected=3
  elif label=="single-frozen-c-compile-link":expected=4
  elif label in ("helper-structural-readback","original-helper-digest"):expected=5
  elif label=="manifest-and-subject-readback":expected=6
  else:need(label=="subject-output");expected=7
  need(len(done)==expected)
  need(not body if expected==0 else body or expected==1)
  need(not cc if expected<4 else cc or expected==4)
 return record
def read_status(identity,path,leaf="status"):
 need(leaf in ("pending","status"))
 fd=open_status_dir(path)
 try:
  before=stamp(os.fstat(fd));need(sorted(os.listdir(fd))==[leaf])
  a=os.stat(leaf,dir_fd=fd,follow_symlinks=False)
  need(stat.S_ISREG(a.st_mode) and stat.S_IMODE(a.st_mode)==0o400 and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and 0<a.st_size<=2048)
  f=known_open(leaf,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC,dir_fd=fd)
  try:
   need(stamp(os.fstat(f))==stamp(a) and clean(f))
   raw=os.pread(f,a.st_size,0);need(len(raw)==a.st_size and os.pread(f,1,a.st_size)==b"" and stamp(os.fstat(f))==stamp(os.stat(leaf,dir_fd=fd,follow_symlinks=False))==stamp(a) and clean(f))
  finally:known_close(f)
  need(stamp(os.fstat(fd))==stamp(os.lstat(path))==before and clean(fd) and sorted(os.listdir(fd))==[leaf])
 finally:known_close(fd)
 v=json.loads(raw);need(type(v) is dict and set(v)=={"schema","identity","record"} and type(v["schema"]) is int and v["schema"]==1)
 record=validate_status(v["record"]);need(raw==status_bytes(identity,record));return record
def write_status(outcome,label):
 need(STATUS_IDENTITY==status_runtime_identity() and STATUS_PATH==status_location() and not ACTIVE and not NETWORK_PENDING and not CUSTODY_UNKNOWN and not S_HELD)
 record=validate_status({"outcome":outcome,"phase":label,"milestones":list(COMPLETED),"body_entered":BODY_CALL_ENTERED,"compile_entered":COMPILE_CALL_ENTERED})
 raw=status_bytes(STATUS_IDENTITY,record);need(len(raw)<=2048);remain()
 fd=open_status_dir(STATUS_PATH)
 try:
  need(os.listdir(fd)==[])
  f=known_open("pending",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o600,dir_fd=fd)
  try:
   a=os.fstat(f);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_gid==os.getgid() and a.st_nlink==1 and stat.S_IMODE(a.st_mode)==0o600 and a.st_size==0 and clean(f))
   need(os.write(f,raw)==len(raw));os.fsync(f);os.fchmod(f,0o400);os.fsync(f)
   b=os.fstat(f);need((a.st_dev,a.st_ino)==(b.st_dev,b.st_ino) and b.st_size==len(raw) and stat.S_IMODE(b.st_mode)==0o400 and stamp(b)==stamp(os.stat("pending",dir_fd=fd,follow_symlinks=False)) and clean(f))
  finally:known_close(f)
  need(sorted(os.listdir(fd))==["pending"] and stamp(os.fstat(fd))==stamp(os.lstat(STATUS_PATH)) and clean(fd));os.fsync(fd)
 finally:known_close(fd)
 need(read_status(STATUS_IDENTITY,STATUS_PATH,"pending")==record)
 fd=open_status_dir(STATUS_PATH)
 try:
  need(sorted(os.listdir(fd))==["pending"] and stamp(os.stat("pending",dir_fd=fd,follow_symlinks=False))==stamp(b));remain()
  os.rename("pending","status",src_dir_fd=fd,dst_dir_fd=fd)
  need(sorted(os.listdir(fd))==["status"] and stamp(os.stat("status",dir_fd=fd,follow_symlinks=False))[:7]==stamp(b)[:7] and stamp(os.fstat(fd))==stamp(os.lstat(STATUS_PATH)));os.fsync(fd)
 finally:known_close(fd)
 need(read_status(STATUS_IDENTITY,STATUS_PATH)==record);remain()
def failure_label():
 label=phase if PHASE=="source-and-stock-preflight" and phase in STOCK_PHASES else PHASE
 need(label in FAILURE_PHASES);return label
def run_once():
 caught=False
 try:main()
 except BaseException:caught=True
 if ACTIVE or NETWORK_PENDING or CUSTODY_UNKNOWN:park_unknown()
 stock_close();need(not S_HELD and not ACTIVE and not NETWORK_PENDING and not CUSTODY_UNKNOWN)
 label=failure_label() if caught else "complete"
 if caught:print("HUB_XRES_STATIC_BUILD_ONLY_REFUSED phase="+label,flush=True)
 if STATUS_IDENTITY is not None and STATUS_PATH is not None:
  try:write_status("refused" if caught else "complete",label)
  except BaseException:
   print("HUB_XRES_STATIC_STATUS_READBACK_REFUSED",flush=True)
   raise SystemExit(1)
 else:need(caught)
 if caught:raise SystemExit(1)
def check_status():
 need(len(sys.argv)==4 and sys.argv[1]=="--check-status")
 identity=status_runtime_identity();record=read_status(identity,status_location())
 mode,key=sys.argv[2:]
 if mode=="milestone" and key in MILESTONES:need(key in record["milestones"])
 elif mode=="entered" and key in ("body","compile"):need(record[key+"_entered"] is True)
 elif mode=="no-refusal" and key in FAILURE_PHASES:need(record["phase"]!=key)
 elif mode=="outcome" and key=="complete":need(record["outcome"]=="complete")
 else:need(False)
if __name__=="__main__":
 try:
  if len(sys.argv)==1:run_once()
  else:check_status()
 except BaseException:raise SystemExit(1)
