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
print(passed,"pure checks passed")
