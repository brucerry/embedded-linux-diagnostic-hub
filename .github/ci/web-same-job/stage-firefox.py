"""Stage precisely the known Firefox tree; exact image-layer bytes are required."""
import gzip, hashlib, os, re, shutil, sys, tarfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler

SIZE = 117602866
LAYER = "47550e174b162d0d5a4d1cc5163efdf5b22c2b33998c7361b826d8c74fdbc284"
DIFF = "ed82e048006c001fffda94d5eda0c6a24ca2ad38d2f8a04d9b675b89f1943b16"
MCR = "https://mcr.microsoft.com/v2/playwright/blobs/sha256:" + LAYER
PREFIX = "ms-playwright/firefox-1543"
EXE = {
    "firefox": "bb965d8ecd6aa9ccbba806742b35849c35181ff420c17c7d9f1cf228f3bb29cb",
    "firefox-bin": "bb965d8ecd6aa9ccbba806742b35849c35181ff420c17c7d9f1cf228f3bb29cb",
    "gfxtest": "c6fc4e643540d38cf7f168e3bffd9a46fcb5eede83b616db7c8fcb0bd003a9fd",
}
def check(ok, why):
    if not ok:
        raise ValueError(why)

class OfficialRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        dst = urlsplit(newurl)
        check(req.full_url == MCR and code in (302,307,308), "unexpected second or invalid registry redirect")
        check(dst.scheme == "https" and dst.netloc == dst.hostname and not dst.fragment
              and re.fullmatch(r"[a-z0-9-]+\.data\.mcr\.microsoft\.com",dst.netloc),
              "unexpected registry data service")
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def fetch(p):
    with build_opener(OfficialRedirect()).open(MCR,timeout=25) as response,p.open("xb") as sink:
        check(response.status==200,"unexpected blob status")
        n=0
        for chunk in iter(lambda:response.read(1024*1024),b""):
            n+=len(chunk)
            check(n<=SIZE,"oversized registry response")
            sink.write(chunk)
        check(n==SIZE,"unexpected registry response size")

def digest(source, cap):
    h=hashlib.sha256()
    n=0
    for chunk in iter(lambda:source.read(1024*1024),b""):
        n+=len(chunk)
        check(n<=cap,"oversized layer or member")
        h.update(chunk)
    return h.hexdigest()

def stage(p, out):
    with p.open("rb") as source:
        check(os.fstat(source.fileno()).st_size==SIZE and digest(source,SIZE)==LAYER,"incorrect compressed digest")
        source.seek(0)
        with gzip.GzipFile(fileobj=source) as expanded:
            check(digest(expanded,325*1024**2)==DIFF,"incorrect expanded digest")
        source.seek(0)
        with tarfile.open(fileobj=source,mode="r:gz") as t:
            rows=t.getmembers()
            chosen=[r for r in rows if r.name==PREFIX or r.name.startswith(PREFIX+"/")]
            check(len(rows)==64 and len(chosen)==57 and sum(r.size for r in chosen)==320457770,"unexpected layer census")
            paths={}
            for r in chosen:
                parts=tuple(r.name.split("/"))
                check(parts not in paths and all(p not in ("",".","..") and "\\" not in p for p in parts)
                      and (r.isfile() or r.isdir()),"unsafe layer path or type")
                paths[parts]=r.isdir()
            check(all(paths.get(p[:n],True) for p in paths for n in range(1,len(p))),"invalid layer prefix")
            out.mkdir(mode=0o700)
            for r in chosen:
                parts=r.name.split("/")[2:]
                dest=out.joinpath(*parts)
                if r.isdir():
                    dest.mkdir(mode=0o700,parents=True,exist_ok=True)
                else:
                    dest.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                    with t.extractfile(r) as member,dest.open("xb") as f:
                        shutil.copyfileobj(member,f)
                    dest.chmod(0o400)
            for name,sha in EXE.items():
                dest=out/"firefox"/name
                with dest.open("rb") as exe:
                    check(digest(exe,4*1024**2)==sha,"incorrect Firefox executable digest")
                dest.chmod(0o500)
    print("verified_pinned_firefox_only")

if __name__=="__main__":
    layer,out=map(Path,sys.argv[1:3])
    if sys.argv[3:]==["--fetch"]:
        fetch(layer)
    elif sys.argv[3:]:
        raise ValueError("unexpected mode")
    stage(layer,out)
