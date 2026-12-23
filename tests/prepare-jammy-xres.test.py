import sys,io,tarfile,lzma
ns={"__name__":"test"}
from pathlib import Path
exec(compile(Path(sys.argv[1]).read_text(),"xres.py","exec"),ns)
passed=0
def test(fn):
 global passed
 fn()
 passed+=1
def reject(fn):
 global passed
 try:fn()
 except Exception:passed+=1;return
 raise AssertionError("unexpected acceptance")
D="a"*64
release=("Origin: Ubuntu\nLabel: Ubuntu\nSuite: jammy\nCodename: jammy\nDate: Thu, 21 Apr 2022 00:00:00 +0000\nArchitectures: amd64\nComponents: main\nSHA256:\n "+D+" 123 main/binary-amd64/Packages.xz\n").encode()
idx=("Package: libxres-dev\nVersion: 2:1.2.1-1\nArchitecture: amd64\nFilename: "+ns["POOL"]+"\nSize: 123\nSHA256: "+D+"\n\n").encode()
test(lambda:ns["index_pin"](release)==(123,D) or (_ for _ in ()).throw(AssertionError()))
reject(lambda:ns["index_pin"](release.replace(b"Suite: jammy",b"Suite: noble")))
reject(lambda:ns["index_pin"](release+b" "+D.encode()+b" 123 main/binary-amd64/Packages.xz\n"))
reject(lambda:ns["index_pin"](release+b"Codename: jammy\n"))
reject(lambda:ns["index_pin"](release.replace(b"Date: Thu, 21 Apr 2022 00:00:00 +0000",b"Date: Thu, 21 Apr 2090 00:00:00 +0000")))
test(lambda:ns["package_pin"](idx)==(123,D) or (_ for _ in ()).throw(AssertionError()))
reject(lambda:ns["package_pin"](idx+idx))
reject(lambda:ns["package_pin"](idx.replace(b"Architecture: amd64",b"Architecture: arm64")))
reject(lambda:ns["package_pin"](idx.replace(b"2:1.2.1-1",b"2:1.2.1-2")))
reject(lambda:ns["package_pin"](idx.replace(b"pool/main",b"pool/universe")))
reject(lambda:ns["package_pin"](idx.replace(b"Size: 123",b"Size: 9999999999")))
test(lambda:ns["unpack_index"](lzma.compress(idx))==idx or (_ for _ in ()).throw(AssertionError()))
reject(lambda:ns["unpack_index"](lzma.compress(idx)+b"trailing"))
def tar(rows):
 b=io.BytesIO()
 with tarfile.open(fileobj=b,mode="w") as x:
  for name,type_,data in rows:
   t=tarfile.TarInfo(name);t.type=type_
   if type_==tarfile.REGTYPE:t.size=len(data);x.addfile(t,io.BytesIO(data))
   else:t.linkname="outside";x.addfile(t)
 return b.getvalue()
rows=[(ns["HEADER"],tarfile.REGTYPE,b"header"),(ns["ARCHIVE"],tarfile.REGTYPE,b"archive")]
test(lambda:set(ns["selected_members"](tar(rows)))=={ns["HEADER"],ns["ARCHIVE"]} or (_ for _ in ()).throw(AssertionError()))
reject(lambda:ns["selected_members"](tar(rows+rows[:1])))
reject(lambda:ns["selected_members"](tar(rows[1:])))
reject(lambda:ns["selected_members"](tar([(ns["HEADER"],tarfile.SYMTYPE,b"")]+rows[1:])))
reject(lambda:ns["selected_members"](tar(rows+[("../bad",tarfile.REGTYPE,b"x")])))
reject(lambda:ns["selected_members"](tar([(ns["HEADER"],tarfile.REGTYPE,b"x"*131073)]+rows[1:])))
from datetime import datetime, timezone, timedelta
from email.utils import format_datetime
now = datetime.now(timezone.utc)
def pocket(suite, date):
 return release.replace(b"Suite: jammy", ("Suite: "+suite).encode()).replace(b"Thu, 21 Apr 2022 00:00:00 +0000",format_datetime(date).encode())
for suite in ("jammy-updates","jammy-security"):
 test(lambda suite=suite: ns["index_pin"](pocket(suite, now-timedelta(hours=1)),suite)==(123,D) or (_ for _ in ()).throw(AssertionError()))
 reject(lambda suite=suite: ns["index_pin"](pocket(suite, now-timedelta(days=8)),suite))
 reject(lambda suite=suite: ns["index_pin"](pocket(suite, now-timedelta(hours=1))+b"Valid-Until: "+format_datetime(now-timedelta(minutes=1)).encode()+b"\n",suite))
test(lambda: ns["require_no_superseding_package"](b"", (123,D)))
test(lambda: ns["require_no_superseding_package"](idx, (123,D)))
reject(lambda: ns["require_no_superseding_package"](idx.replace(b"2:1.2.1-1",b"2:1.2.1-2"),(123,D)))
reject(lambda: ns["require_no_superseding_package"](idx.replace(D.encode(),b"b"*64),(123,D)))
reject(lambda: ns["require_no_superseding_package"](b"Package: libxres1\nArchitecture: amd64\nVersion: 2:1.2.1-2\n",(123,D)))
# Trusted source bytes, exact full primary signature, and read-only private key predicates.
from types import SimpleNamespace
from unittest.mock import patch
import stat
key=ns["trusted_key"]()
test(lambda: len(key)==1167 and ns["sha"](key)==ns["KEY_SHA256"] or (_ for _ in ()).throw(AssertionError()))
reject(lambda:ns["trusted_key"](ns["KEY_B64"][:-4]))
reject(lambda:ns["trusted_key"]("A"+ns["KEY_B64"][1:]))
reject(lambda:ns["trusted_key"](ns["KEY_B64"]+"!"))
fpr=ns["KEY_FPR"].encode()
good=b"[GNUPG:] GOODSIG "+fpr[-16:]+b" Ubuntu Archive Automatic Signing Key (2018)\n"
valid=b"[GNUPG:] VALIDSIG "+fpr+b" 2026-12-23 1797984000 0 4 0 1 10 01 "+fpr+b"\n"
test(lambda:ns["check_signature_status"](good+valid))
for status in (valid,good,good+valid+valid,good+good+valid,
               good+valid.replace(fpr,b"A"*40,1),
               good+valid.replace(b" "+fpr+b"\n",b" "+b"A"*40+b"\n"),
               good+valid.replace(b" 1 10 01 ",b" 1 2 01 "),
               good+valid.replace(b" 1 10 01 ",b" 1 10 00 "),
               good+valid+b"[GNUPG:] REVKEYSIG 871920D1991BC93C\n",
               good+valid+b"[GNUPG:] EXPKEYSIG 871920D1991BC93C\n",
               good+valid+b"[GNUPG:] NO_PUBKEY 1111111111111111\n",
               good+valid+b"unframed text\n"):
 reject(lambda status=status:ns["check_signature_status"](status))
uid=1001
metadata=dict(st_dev=8,st_ino=4,st_mode=stat.S_IFREG|0o400,st_uid=uid,
              st_nlink=1,st_size=1167,st_mtime_ns=100,st_ctime_ns=101)
test(lambda:ns["key_stamp"](SimpleNamespace(**metadata),uid))
for change in (dict(st_mode=stat.S_IFREG|0o440),dict(st_mode=stat.S_IFREG|0o420),
               dict(st_mode=stat.S_IFREG|0o600),dict(st_mode=stat.S_IFLNK|0o400),
               dict(st_uid=0),dict(st_nlink=2),dict(st_size=1168)):
 reject(lambda change=change:ns["key_stamp"](SimpleNamespace(**(metadata|change)),uid))
# All three pockets share this exact wrapper, with no implicit system keyring.
calls=[]
root,gnupg,keyring,signed,output=map(Path,("/private","/private/gnupg","/private/key.gpg","/private/InRelease","/private/Release"))
fake=lambda args, maximum: calls.append((args,maximum)) or good+valid
with patch.dict(ns,{"directory_pin":lambda *_: (1,), "keyring_pin":lambda *_: (2,), "run":fake}), \
     patch.object(ns["os"].path,"lexists",return_value=False), \
     patch.object(Path,"is_file",return_value=True), patch.object(Path,"is_symlink",return_value=False), \
     patch.object(Path,"stat",return_value=SimpleNamespace(st_size=1)):
 test(lambda:ns["verify_release"](root,(1,),gnupg,(1,),keyring,(2,),signed,output,uid))
 assert calls==[(["/usr/bin/gpgv","--homedir",str(gnupg),"--keyring",str(keyring),
                 "--status-fd","1","--output",str(output),str(signed)],65536)]
 reject(lambda:ns["verify_release"](root,(9,),gnupg,(1,),keyring,(2,),signed,output,uid))
 reject(lambda:ns["verify_release"](root,(1,),gnupg,(1,),keyring,(9,),signed,output,uid))
 assert len(calls)==1
def refuse_phase(fn, phase):
 global passed
 try: fn()
 except Exception:
  assert ns["phase"]==phase
  passed+=1
  return
 raise AssertionError("unexpected acceptance")
refuse_phase(lambda:ns["fetch"]("not-allowed",10,detail="base-index"),"base-index-route")
refuse_phase(lambda:ns["unpack_index"](b"invalid"+b"x"*64,"base-index"),"base-index-xz-magic")
refuse_phase(lambda:ns["unpack_index"](lzma.compress(b"x")[:-4],"base-index"),"base-index-xz-eof")
refuse_phase(lambda:ns["unpack_index"](lzma.compress(b"x")+b"trailing","base-index"),"base-index-xz-tail")
refuse_phase(lambda:ns["package_pin"](b"\xff","base-index"),"base-index-utf8")
refuse_phase(lambda:ns["package_pin"](b"invalid\n","base-index"),"base-index-paragraph")
refuse_phase(lambda:ns["package_pin"](idx+idx,"base-index"),"base-index-package-unique")
refuse_phase(lambda:ns["package_pin"](idx.replace(b"amd64",b"arm64",1),"base-index"),"base-index-package-arch")
refuse_phase(lambda:ns["package_pin"](idx.replace(b"2:1.2.1-1",b"2:1.2.1-2"),"base-index"),"base-index-package-version")
refuse_phase(lambda:ns["package_pin"](idx.replace(b"pool/main",b"pool/universe"),"base-index"),"base-index-package-path")
refuse_phase(lambda:ns["package_pin"](idx.replace(b"Size: 123",b"Size: 9999999999"),"base-index"),"base-index-package-pin")
refuse_phase(lambda:ns["require_no_superseding_package"](idx.replace(b"2:1.2.1-1",b"2:1.2.1-2"),(123,D),"current-pocket-index"),"current-pocket-index-package-version")
class IndexResponse:
 status=200
 def __enter__(self): return self
 def __exit__(self,*_): return None
 def geturl(self): return ns["BASE"]+"dists/jammy/"+ns["INDEX"]
 def read(self,maximum): return b"xyz"
response=IndexResponse()
with patch.object(ns["urllib"].request,"build_opener",return_value=SimpleNamespace(open=lambda *_args,**_kw: response)):
 refuse_phase(lambda:ns["fetch"]("dists/jammy/"+ns["INDEX"],10,4,D,detail="base-index"),"base-index-size")
 refuse_phase(lambda:ns["fetch"]("dists/jammy/"+ns["INDEX"],10,3,D,detail="base-index"),"base-index-digest")
 response.status=302
 refuse_phase(lambda:ns["fetch"]("dists/jammy/"+ns["INDEX"],10,3,D,detail="base-index"),"base-index-http")
# All valid full streams and permitted stream padding are consumed, never prefix-only.
xz=lambda v,check=lzma.CHECK_CRC64:lzma.compress(v,format=lzma.FORMAT_XZ,check=check)
parts=[xz(b"first"),xz(b"second"),xz(b"third")]
for framed,wanted in (
 (parts[0]+parts[1],b"firstsecond"),
 (parts[0]+b"\0"*4+parts[1]+b"\0"*8+parts[2]+b"\0"*12,b"firstsecondthird"),
 (parts[0]+b"\0"*4,b"first"),
 (xz(b"")+parts[0],b"first"),
 (xz(b"first",lzma.CHECK_NONE)+xz(b"second",lzma.CHECK_SHA256),b"firstsecond"),
 (xz(idx[:17])+xz(idx[17:]),idx)):
 test(lambda framed=framed,wanted=wanted:ns["unpack_index"](framed,"base-index")==wanted or (_ for _ in ()).throw(AssertionError()))
for framed in (b"",b"\0"*4,b"\0"*4+parts[0],b"\0"*12+parts[0]+parts[1]):
 reject(lambda framed=framed:ns["unpack_index"](framed,"base-index"))
for bad in (b"\0",b"\0"*2,b"\0"*3,b"\0"*5,b"\0"*7):
 refuse_phase(lambda bad=bad:ns["unpack_index"](parts[0]+bad,"base-index"),"base-index-xz-padding")
 refuse_phase(lambda bad=bad:ns["unpack_index"](parts[0]+bad+parts[1],"base-index"),"base-index-xz-padding")
for suffix in (b"junk",b"\0"*4+b"junk",b"junk"+parts[1],lzma.compress(b"x",format=lzma.FORMAT_ALONE)):
 refuse_phase(lambda suffix=suffix:ns["unpack_index"](parts[0]+suffix,"base-index"),"base-index-xz-tail")
for trunc in (parts[1][:-4],parts[1][:12]):
 refuse_phase(lambda trunc=trunc:ns["unpack_index"](parts[0]+trunc,"base-index"),"base-index-xz-eof")
corrupt=bytearray(parts[1]);corrupt[8]^=1
refuse_phase(lambda:ns["unpack_index"](parts[0]+corrupt,"base-index"),"base-index-xz-decode")
with patch.dict(ns,{"INDEX_OUTPUT_CAP":10}):
 test(lambda:ns["unpack_index"](xz(b"12345")+xz(b"12345"))==b"1234512345" or (_ for _ in ()).throw(AssertionError()))
 refuse_phase(lambda:ns["unpack_index"](xz(b"12345")+xz(b"123456"),"base-index"),"base-index-xz-bound")
 refuse_phase(lambda:ns["unpack_index"](xz(b"12345678901"),"base-index"),"base-index-xz-bound")
with patch.dict(ns,{"INDEX_XZ_STREAM_CAP":2}):
 test(lambda:ns["unpack_index"](parts[0]+parts[1])==b"firstsecond" or (_ for _ in ()).throw(AssertionError()))
 refuse_phase(lambda:ns["unpack_index"](b"".join(parts),"base-index"),"base-index-xz-stream-cap")
with patch.dict(ns,{"INDEX_COMPRESSED_CAP":len(parts[0])-1}):
 refuse_phase(lambda:ns["unpack_index"](parts[0],"base-index"),"base-index-xz-input-bound")
# A valid second stream cannot hide a conflicting duplicate package stanza.
refuse_phase(lambda:ns["package_pin"](ns["unpack_index"](xz(idx)+xz(idx)),"base-index"),"base-index-package-unique")
print(passed,"pure checks passed")
