# Public publisher ZIP historical byte comparison only. No Windows provider admission.
import hashlib
import http.client
import os
import re
import ssl
import struct
import sys
import time
import urllib.request
import zlib

OWNER_DATA = True
REPO = "brucerry/embedded-linux-diagnostic-hub"
BRANCH = "refs/heads/ci/v060-windows-getter-ps7611-publisher-zip-tls12-20261227"
WORKFLOW = ".github/workflows/v060-windows-registry-timing-provenance.yml"
HOST = "api.github.com"
PATH = "/repos/PowerShell/PowerShell/releases/assets/851905300"
SIZE = 109631526
SHA = "6be9b24d7675e053209e4c7a388f01524d95c8eb083523b45ee40523d91a463a"
ROLES = (
    ("System.Private.CoreLib.dll", 16033616, "d13612758547cc809930abb1c3ed60e147576b9d6805d4484c9778952b778a23"),
    ("System.Management.Automation.dll", 19674936, "f650c1e47a91991bb2abea37f1cbd3bc73c17d28c096d91f25896f37e0c34fcf"),
    ("System.Collections.Specialized.dll", 104232, "f96241cf3a366a04abf89c841770fdc138c19040d6ebaa1365e1d56819a097bf"),
)
CAP = 134217728
CHUNK = 65536
PHASE = "context"

class Refused(Exception):
    pass

def need(value):
    if not value:
        raise Refused()

def context():
    e = os.environ
    need(sys.platform == "linux" and sys.executable == "/usr/bin/python3" and sys.maxsize == 2**63-1 and sys.version_info[:2] == (3,12))
    need(e.get("GITHUB_REPOSITORY") == REPO and e.get("GITHUB_REPOSITORY_ID") == "1405501450" and e.get("GITHUB_ACTOR") == "brucerry")
    need(e.get("GITHUB_EVENT_NAME") == "push" and e.get("GITHUB_RUN_ATTEMPT") == "1" and e.get("GITHUB_REF") == BRANCH)
    need(e.get("RUNNER_ENVIRONMENT") == "github-hosted" and e.get("RUNNER_OS") == "Linux" and e.get("RUNNER_ARCH") == "X64")
    need(re.fullmatch("[a-f0-9]{40}", e.get("GITHUB_SHA", "")) and e.get("GITHUB_WORKFLOW_SHA") == e["GITHUB_SHA"])
    need(e.get("GITHUB_WORKFLOW_REF") == REPO + "/" + WORKFLOW + "@" + BRANCH and os.getcwd() == e.get("GITHUB_WORKSPACE"))

def live(deadline):
    need(time.monotonic() < deadline)

def fields(fmt, data, at):
    n = struct.calcsize(fmt)
    need(0 <= at <= len(data) - n)
    return struct.unpack_from(fmt, data, at)

def safe_name(raw):
    need(1 <= len(raw) <= 240 and all(c < 128 for c in raw))
    name = raw.decode("ascii")
    is_dir = name.endswith("/")
    plain = name[:-1] if is_dir else name
    parts = plain.split("/")
    need(1 <= len(parts) <= 16)
    for p in parts:
        need(re.fullmatch("[A-Za-z0-9._-]{1,180}", p) and p not in (".", "..") and not p.endswith("."))
        need(not re.fullmatch("(?:con|prn|aux|nul|conin\\$|conout\\$|com[0-9]|lpt[0-9])", p.split(".")[0], re.I))
    return plain, is_dir

def register(reg, plain, is_dir):
    parts = plain.split("/")
    for i in range(1, len(parts)+1):
        name = "/".join(parts[:i])
        key = name.lower()
        leaf = i == len(parts)
        directory = is_dir or not leaf
        if key in reg:
            old, olddir, explicit = reg[key]
            need(old == name and olddir == directory and not (leaf and explicit))
            if leaf:
                reg[key] = (name, directory, True)
        else:
            need(len(reg) < 65536)
            reg[key] = (name, directory, leaf)

def parse_zip(data, deadline):
    # Narrow classic ZIP subset, no extra fields/comments or ZIP64. Full geometry
    # checked before any selected body decoding. No generic extraction.
    need(22 <= len(data) <= CAP)
    end = len(data)-22
    s,disk,cd_disk,n_disk,n,cd_size,cd_at,comment = fields("<4s4H2IH", data,end)
    need(s == b"PK\x05\x06" and disk == cd_disk == comment == 0)
    need(n_disk == n and 1 <= n <= 8192 and n != 65535)
    need(cd_size != 0xffffffff and cd_at != 0xffffffff and cd_size <= 16777216 and 0 < cd_at <= end and cd_size == end-cd_at)
    need(end < 20 or data[end-20:end-16] != b"PK\x06\x07")
    at=cd_at; rows=[]; reg={};total=0
    for _ in range(n):
        live(deadline)
        need(at <= end-46)
        sig,made,ver,flags,method,tm,dt,crc,cs,us,nl,xl,cl,ds,ia,ea,off = fields("<4s6H3I5H2I", data,at)
        need(sig == b"PK\x01\x02" and ds == xl == cl == 0 and 1 <= nl <= 240)
        need(ia & ~1 == 0 and (made >> 8) in (0,3,10) and ver in (10,20) and flags & ~0x0808 == 0 and method in (0,8))
        need(cs != 0xffffffff and us != 0xffffffff and off != 0xffffffff and off < cd_at and cs <= cd_at and us <= CAP)
        need(nl <= end-at-46)
        raw=bytes(data[at+46:at+46+nl])
        plain,directory=safe_name(raw);register(reg,plain,directory)
        unix_type=(ea >> 16) & 0xf000
        dos=ea & 0xffff
        need(dos & 0x0408 == 0 and unix_type in (0,0x4000 if directory else 0x8000))
        need(directory or dos & 0x10 == 0)
        if directory:
            need(us == crc == 0 and ((method == 0 and cs == 0) or (method == 8 and cs == 2)))
        else:
            need((method == 0 and cs == us) or method == 8)
        total += us
        need(total <= 1073741824)
        rows.append((off,raw,plain,directory,ver,flags,method,tm,dt,crc,cs,us))
        at+=46+nl
    need(at==end)
    rows.sort(key=lambda r:r[0])
    need(rows[0][0] == 0)
    result={}
    for i,row in enumerate(rows):
        live(deadline)
        off,raw,plain,directory,ver,flags,method,tm,dt,crc,cs,us=row
        after=rows[i+1][0] if i+1<len(rows) else cd_at
        need(off < after <= cd_at and after-off >= 30)
        sig,lv,lf,lm,lt,ld,lc,lcs,lus,nl,xl=fields("<4s5H3I2H", data,off)
        need(sig == b"PK\x03\x04" and (lv,lf,lm,lt,ld)==(ver,flags,method,tm,dt) and xl==0 and nl==len(raw))
        start=off+30+nl
        need(start <= after and bytes(data[off+30:start]) == raw and cs <= after-start)
        stop=start+cs
        if flags & 8:
            need((lc,lcs,lus)==(0,0,0))
            ndesc=after-stop
            if ndesc==16:
                need(data[stop:stop+4] == b"PK\x07\x08")
                stop+=4
            else:
                need(ndesc==12)
            need(fields("<3I",data,stop)==(crc,cs,us))
        else:
            need((lc,lcs,lus)==(crc,cs,us) and stop==after)
        if directory and method==8:
            need(data[start:start+cs] == b"\x03\x00")
        if not directory:
            need(plain not in result)
            result[plain]=(start,cs,us,crc,method)
    return result,len(rows)

def selected(data,row,deadline):
    start,cs,us,crc,method=row
    need(us <= CAP and cs <= CAP and 0 <= start <= len(data)-cs)
    h=hashlib.sha256();actual_crc=0;count=0
    zz=zlib.decompressobj(-15) if method==8 else None
    at=start
    while at<start+cs:
        live(deadline)
        n=min(CHUNK,start+cs-at)
        b=data[at:at+n]
        at+=n
        if zz is None:
            out=b
            need(count+len(out)<=us)
            h.update(out);actual_crc=zlib.crc32(out,actual_crc);count+=len(out)
        else:
            while True:
                live(deadline)
                out=zz.decompress(b,min(CHUNK,us-count+1))
                need(count+len(out)<=us and not zz.unused_data)
                h.update(out);actual_crc=zlib.crc32(out,actual_crc);count+=len(out)
                rest=zz.unconsumed_tail
                if rest:
                    need(len(rest)<len(b) or len(out)>0)
                    b=rest
                elif len(out)==CHUNK and not zz.eof:
                    b=b""
                else:
                    break
            need(not zz.eof or at==start+cs)
    if zz is not None:
        need(zz.eof and not zz.unused_data and not zz.unconsumed_tail)
    need(count==us and actual_crc==crc)
    return count,h.hexdigest()

def sample(name=b"a.dll", payload=b"abc", desc=False, deflate=False):
    crc=zlib.crc32(payload)
    if deflate:
        z=zlib.compressobj(wbits=-15)
        body=z.compress(payload)+z.flush()
    else:
        body=payload
    m=8 if deflate else 0;f=8 if desc else 0
    local=struct.pack("<4s5H3I2H",b"PK\x03\x04",20,f,m,0,0,
                      *( (0,0,0) if desc else (crc,len(body),len(payload)) ),len(name),0)+name+body
    if desc:
        local+=struct.pack("<4s3I",b"PK\x07\x08",crc,len(body),len(payload))
    central=struct.pack("<4s6H3I5H2I",b"PK\x01\x02",20,20,f,m,0,0,crc,len(body),len(payload),len(name),0,0,0,0,0,0)+name
    tail=struct.pack("<4s4H2IH",b"PK\x05\x06",0,0,1,1,len(central),len(local),0)
    return local+central+tail

def offline():
    global PHASE
    now=time.monotonic()+15
    PHASE="offline-hash"
    need(hashlib.sha256(b"abc").hexdigest()=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    PHASE="offline-crc"
    need(zlib.crc32(b"123456789")==0xcbf43926)
    index=0
    for desc in (False,True):
        for deflate in (False,True):
            index+=1
            PHASE="offline-fixture-build-"+str(index)
            a=sample(desc=desc,deflate=deflate)
            PHASE="offline-fixture-geometry-"+str(index)
            rows,n=parse_zip(a,now)
            PHASE="offline-fixture-selected-"+str(index)
            need(n==1 and selected(a,rows["a.dll"],now)==(3,hashlib.sha256(b"abc").hexdigest()))
    PHASE="offline-negative-build"
    for i,a in enumerate((sample(name=b"../x"),sample(name=b"CON.txt"),sample()+b"x",b"x"+sample()),1):
        PHASE="offline-negative-geometry-"+str(i)
        try:
            parse_zip(a,now)
        except Refused:
            pass
        else:
            raise Refused()
    PHASE="offline-corrupt-build"
    a=bytearray(sample());a[35]^=1
    try:
        PHASE="offline-corrupt-geometry"
        rows,_=parse_zip(a,now)
        PHASE="offline-corrupt-selected"
        selected(a,rows["a.dll"],now)
    except Refused:
        pass
    else:
        raise Refused()
    # Stock platform TLS context capability, not a signed CA or provider proof.
    PHASE="offline-ssl-keylog-env"
    need(not os.environ.get("SSLKEYLOGFILE"))
    PHASE="offline-ssl-cert-file-env"
    need(not os.environ.get("SSL_CERT_FILE"))
    PHASE="offline-ssl-cert-dir-env"
    need(not os.environ.get("SSL_CERT_DIR"))
    PHASE="offline-ssl-context"
    ctx=ssl.create_default_context()
    PHASE="offline-ssl-verify"
    need(ctx.verify_mode==ssl.CERT_REQUIRED)
    PHASE="offline-ssl-hostname"
    need(ctx.check_hostname)
    PHASE="offline-ssl-min-class"
    before_min=ctx.minimum_version
    low=(ssl.TLSVersion.MINIMUM_SUPPORTED,ssl.TLSVersion.SSLv3,ssl.TLSVersion.TLSv1,ssl.TLSVersion.TLSv1_1)
    high=(ssl.TLSVersion.TLSv1_2,ssl.TLSVersion.TLSv1_3)
    need(before_min in low+high)
    expected=ssl.TLSVersion.TLSv1_2 if before_min in low else before_min
    PHASE="offline-ssl-min-snapshot"
    before=(ctx.options,ctx.maximum_version,ctx.security_level,ctx.protocol,ctx.verify_flags,ctx.verify_mode,ctx.check_hostname)
    need(before[3]==ssl.PROTOCOL_TLS_CLIENT and before[5]==ssl.CERT_REQUIRED and before[6])
    PHASE="offline-ssl-max"
    need(before[1]==ssl.TLSVersion.MAXIMUM_SUPPORTED or (before[1] in high and before[1]>=expected))
    if before_min in low:
        PHASE="offline-ssl-strengthen"
        ctx.minimum_version=ssl.TLSVersion.TLSv1_2
    PHASE="offline-ssl-min-tls"
    need(ctx.minimum_version==expected and ctx.minimum_version>=ssl.TLSVersion.TLSv1_2)
    PHASE="offline-ssl-parity"
    need((ctx.options,ctx.maximum_version,ctx.security_level,ctx.protocol,ctx.verify_flags,ctx.verify_mode,ctx.check_hostname)==before)
    need(ctx.verify_mode==ssl.CERT_REQUIRED and ctx.check_hostname)
    return ctx,expected,before

def fetch(ctx,expected_min,protected_before,deadline):
    global PHASE
    PHASE="route"
    # Normal runner route only. Do not clear/override proxy or TLS env. Refuse
    # before network if the platform supplies any proxy route or URL credentials.
    need(not any(k.lower().endswith("_proxy") and bool(v) for k,v in os.environ.items()))
    need(not urllib.request.getproxies())
    need(not any(os.environ.get(k) for k in ("GITHUB_TOKEN","GH_TOKEN","GITHUB_PAT","SSLKEYLOGFILE")))
    need(ctx.verify_mode==ssl.CERT_REQUIRED and ctx.check_hostname and ctx.minimum_version in (ssl.TLSVersion.TLSv1_2,ssl.TLSVersion.TLSv1_3))
    need(ctx.minimum_version==expected_min and (ctx.options,ctx.maximum_version,ctx.security_level,ctx.protocol,ctx.verify_flags,ctx.verify_mode,ctx.check_hostname)==protected_before)
    PHASE="transport"
    c=None;r=None
    try:
        c=http.client.HTTPSConnection(HOST,443,timeout=20,context=ctx)
        # No auth, cookies, redirects, range, proxy or decompression. One GET.
        c.request("GET",PATH,headers={"Accept":"application/octet-stream","Accept-Encoding":"identity","User-Agent":"Hub-public-data-check/1","Connection":"close"})
        r=c.getresponse()
        PHASE="headers"
        need(r.status==200 and r.getheader("Location") is None and r.getheader("Content-Encoding") is None and r.getheader("Transfer-Encoding") is None)
        lengths=r.headers.get_all("Content-Length") or []
        need(lengths==[str(SIZE)] and r.getheader("Content-Type") in ("application/octet-stream","application/zip"))
        PHASE="body"
        archive=bytearray(SIZE);h=hashlib.sha256();at=0
        while at<SIZE:
            live(deadline)
            n=min(CHUNK,SIZE-at);b=r.read(n)
            need(0<len(b)<=n)
            archive[at:at+len(b)]=b;at+=len(b);h.update(b)
        need(at==SIZE and r.read(1)==b"" and h.hexdigest()==SHA)
        live(deadline)
        r.close();r=None;c.close();c=None
        return archive
    finally:
        if r is not None:r.close()
        if c is not None:c.close()

def main():
    global PHASE
    context()
    need(sys.argv[1:] in (["--pure"],["--data"]))
    PHASE="offline"
    ctx,expected_min,protected_before=offline()
    if sys.argv[1:] == ["--pure"]:
        print("HUB_GETTER_PS7611_ZIP_PURE_OK platformStock=true sslContext=true tlsMinimumConfigured=true zipSynthetic=true network=false qualification=false")
        return
    PHASE="owner"
    need(OWNER_DATA)
    deadline=time.monotonic()+240
    archive=fetch(ctx,expected_min,protected_before,deadline)
    PHASE="geometry"
    rows,n=parse_zip(archive,deadline)
    PHASE="selected"
    marks=[]
    for name,size,digest in ROLES:
        need(name in rows and rows[name][2]==size)
        need(selected(archive,rows[name],deadline)==(size,digest))
        marks.append(True)
    need(len(marks)==3 and all(marks) and hashlib.sha256(archive).hexdigest()==SHA)
    live(deadline)
    del archive
    print("HUB_GETTER_PS7611_ZIP_DATA_OK wholeSha=exact bytes=109631526 members=3 historicalNamedBytesEqual=true geometry=true crc=true platformStock=true signature=false loadedImage=false providerAdmitted=false type=false codeAdmission=false release=false")

if __name__ == "__main__":
    try:
        main()
    except BaseException:
        if not re.fullmatch(r"(?:context|offline|owner|route|transport|headers|body|geometry|selected|offline-(?:hash|crc|fixture-(?:build|geometry|selected)-[1-4]|negative-(?:build|geometry-[1-4])|corrupt-(?:build|geometry|selected)|ssl-(?:keylog-env|cert-file-env|cert-dir-env|context|verify|hostname|min-class|min-snapshot|max|strengthen|min-tls|parity)))",PHASE):
            PHASE="context"
        print("HUB_GETTER_PS7611_ZIP_REFUSED phase="+PHASE+" signature=false providerAdmitted=false codeAdmission=false release=false")
        sys.exit(1)
