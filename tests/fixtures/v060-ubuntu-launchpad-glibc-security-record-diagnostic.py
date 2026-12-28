#!/usr/bin/env python3
# Dormant fixed historical official Ubuntu source metadata verification; no archive fetch or loader.
import base64, datetime, hashlib, hmac, http.client, ipaddress, json, os, re, socket, ssl, stat, struct, sys, time, zlib, importlib.machinery
OWNER_APPROVED=True
METADATA_ONLY=True
BUILTIN_PROVIDER_APPROVED=True
NETWORK_APPROVED=True
HOST="api.launchpad.net"
PUB_PATH="/1.0/ubuntu/+archive/primary/+sourcepub/19024843"
# Exactly one fixed canonical source publication metadata GET. No other operation or payload.
BRANCH="refs/heads/ci/v060-ubuntu-launchpad-glibc-security-record-diagnostic-20261228"
STAMP=1797206400
FPR=bytes.fromhex("f6ecb3762474eda9d21b7022871920d1991bc93c")
KEY_ARMOR=b"""-----BEGIN PGP PUBLIC KEY BLOCK-----

mQINBFufwdoBEADv/Gxytx/LcSXYuM0MwKojbBye81s0G1nEx+lz6VAUpIUZnbkq
dXBHC+dwrGS/CeeLuAjPRLU8AoxE/jjvZVp8xFGEWHYdklqXGZ/gJfP5d3fIUBtZ
HZEJl8B8m9pMHf/AQQdsC+YzizSG5t5Mhnotw044LXtdEEkx2t6Jz0OGrh+5Ioxq
X7pZiq6Cv19BohaUioKMdp7ES6RYfN7ol6HSLFlrMXtVfh/ijpN9j3ZhVGVeRC8k
KHQsJ5PkIbmvxBiUh7SJmfZUx0IQhNMaDHXfdZAGNtnhzzNReb1FqNLSVkrS/Pns
AQzMhG1BDm2VOSF64jebKXffFqM5LXRQTeqTLsjUbbrqR6s/GCO8UF7jfUj6I7ta
LygmsHO/JD4jpKRC0gbpUBfaiJyLvuepx3kWoqL3sN0LhlMI80+fA7GTvoOx4tpq
VlzlE6TajYu+jfW3QpOFS5ewEMdL26hzxsZg/geZvTbArcP+OsJKRmhv4kNo6Ayd
yHQ/3ZV/f3X9mT3/SPLbJaumkgp3Yzd6t5PeBu+ZQk/mN5WNNuaihNEV7llb1Zhv
Y0Fxu9BVd/BNl0rzuxp3rIinB2TX2SCg7wE5xXkwXuQ/2eTDE0v0HlGntkuZjGow
DZkxHZQSxZVOzdZCRVaX/WEFLpKa2AQpw5RJrQ4oZ/OfifXyJzP27o03wQARAQAB
tEJVYnVudHUgQXJjaGl2ZSBBdXRvbWF0aWMgU2lnbmluZyBLZXkgKDIwMTgpIDxm
dHBtYXN0ZXJAdWJ1bnR1LmNvbT6JAjgEEwEKACIFAlufwdoCGwMGCwkIBwMCBhUI
AgkKCwQWAgMBAh4BAheAAAoJEIcZINGZG8k8LHMQAKS2cnxz/5WaoCOWArf5g6UH
beOCgc5DBm0hCuFDZWWv427aGei3CPuLw0DGLCXZdyc5dqE8mvjMlOmmAKKlj1uG
g3TYCbQWjWPeMnBPZbkFgkZoXJ7/6CB7bWRht1sHzpt1LTZ+SYDwOwJ68QRp7DRa
Zl9Y6QiUbeuhq2DUcTofVbBxbhrckN4ZteLvm+/nG9m/ciopc66LwRdkxqfJ32Cy
q+1TS5VaIJDG7DWziG+Kbu6qCDM4QNlg3LH7p14CrRxAbc4lvohRgsV4eQqsIcdF
kuVY5HPPj2K8TqpY6STe8Gh0aprG1RV8ZKay3KSMpnyV1fAKn4fM9byiLzQAovC0
LZ9MMMsrAS/45AvC3IEKSShjLFn1X1dRCiO6/7jmZEoZtAp53hkf8SMBsi78hVNr
BumZwfIdBA1v22+LY4xQK8q4XCoRcA9G+pvzU9YVW7cRnDZZGl0uwOw7z9PkQBF5
KFKjWDz4fCk+K6+YtGpovGKekGBb8I7EA6UpvPgqA/QdI0t1IBP0N06RQcs1fUaA
QEtz6DGy5zkRhR4pGSZn+dFET7PdAjEK84y7BdY4t+U1jcSIvBj0F2B7LwRL7xGp
SpIKi/ekAXLs117bvFHaCvmUYN7JVp1GMmVFxhIdx6CFm3fxG8QjNb5tere/YqK+
uOgcXny1UlwtCUzlrSaP
=9AdM
-----END PGP PUBLIC KEY BLOCK-----
"""
KAT_ARMOR=b"""-----BEGIN PGP PUBLIC KEY BLOCK-----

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
x39xjsY5atKw0oo8
=iJCM
-----END PGP PUBLIC KEY BLOCK-----
"""
DEADLINE=None
phase="authorization"
pending=False
requests=0
signed=False
index_match=False
class Refused(ValueError):pass
def need(ok,code="grammar"):
    if not ok:raise Refused(code)
def remaining():
    x=DEADLINE-time.monotonic()
    need(x>0)
    return min(x,20.)
def public_ipv4(value):
    ip=ipaddress.ip_address(value)
    return ip.version==4 and ip.is_global and not (ip.is_private or ip.is_reserved or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified)

class OneAddressHTTPS(http.client.HTTPSConnection):
    def __init__(self,host,context):
        need(host==HOST)
        super().__init__(host,443,timeout=remaining(),context=context)
        self.raw_owner=None
        self.tls_owner=None
        self.connect_calls=0
    def connect(self):
        global phase
        self.connect_calls+=1
        need(self.connect_calls==1)
        phase="dns"
        rows=socket.getaddrinfo(self.host,443,family=socket.AF_INET,type=socket.SOCK_STREAM,proto=socket.IPPROTO_TCP)
        need(1<=len(rows)<=16)
        addresses=[]
        for family,typ,proto,canon,addr in rows:
            need(family==socket.AF_INET and typ==socket.SOCK_STREAM and proto==socket.IPPROTO_TCP and addr[1]==443 and public_ipv4(addr[0]))
            addresses.append(str(ipaddress.ip_address(addr[0])))
        chosen=sorted(set(addresses))[0]
        phase="tls"
        self.raw_owner=socket.socket(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP)
        self.raw_owner.settimeout(remaining())
        self.raw_owner.connect((chosen,443))
        need(self.raw_owner.getpeername()==(chosen,443))
        self.raw_owner.settimeout(remaining())
        self.tls_owner=self._context.wrap_socket(self.raw_owner,server_hostname=self.host)
        self.sock=self.tls_owner
        need(self.tls_owner.getpeername()==(chosen,443))
    def retire(self):
        try:
            self.close()
        finally:
            try:
                if self.tls_owner is not None:self.tls_owner.close()
            finally:
                if self.raw_owner is not None:self.raw_owner.close()
        need(self.sock is None and (self.tls_owner is None or self.tls_owner.fileno()==-1) and (self.raw_owner is None or self.raw_owner.fileno()==-1))


def request(target,cap,exact=None):
    global phase,pending,requests
    need(METADATA_ONLY and NETWORK_APPROVED and not pending and requests==0 and target==PUB_PATH and exact is None and cap==1048576)
    phase="request";pending=True
    conn=OneAddressHTTPS(HOST,CONTEXT)
    r=None
    try:
        requests+=1
        conn.request("GET",target,headers={"Accept":"application/json","Accept-Encoding":"identity","User-Agent":"Hub-public-publication-metadata/1","Connection":"close"})
        r=conn.getresponse();phase="framing"
        headers=r.getheaders();need(len(headers)<=64)
        def values(k):return [v for n,v in headers if n.lower()==k]
        need(values("content-type") in (["application/json"],["application/json; charset=utf-8"],["application/json; charset=UTF-8"]))
        need(r.status==200 and not values("location") and not values("transfer-encoding") and values("content-encoding") in ([],["identity"]) and not values("www-authenticate") and not values("proxy-authenticate"))
        cl=values("content-length")
        need(len(cl)==1 and re.fullmatch(r"[1-9][0-9]{0,8}",cl[0]) is not None)
        n=int(cl[0]);need(0<n<=cap and r.length==n and (exact is None or n==exact))
        phase="body";raw=bytearray()
        while len(raw)<n:
            conn.tls_owner.settimeout(remaining())
            b=r.read1(min(65536,n-len(raw)));need(0<len(b)<=n-len(raw));raw.extend(b)
        need(r.length==0 and r.read(1)==b"")
    finally:
        try:
            if r is not None:r.close()
        finally:conn.retire()
        need(r is None or r.isclosed())
        pending=False
    remaining();return bytes(raw)

def be(x,n):return x.to_bytes(n,"big")
def num(x):return int.from_bytes(x,"big")
class Cursor:
    def __init__(self,b):self.b=b;self.i=0
    def take(self,n):
        need(type(n) is int and 0<=n<=len(self.b)-self.i)
        r=self.b[self.i:self.i+n];self.i+=n;return r
    def one(self):return self.take(1)[0]
    def done(self):return self.i==len(self.b)
def crc24(b):
    c=0xb704ce
    for x in b:
        c^=x<<16
        for _ in range(8):
            c<<=1
            if c&0x1000000:c^=0x1864cfb
    return be(c&0xffffff,3)
def lines(b,cap):
    need(0<len(b)<=cap and b.endswith(b"\n"))
    if b"\r" in b:
        need(b.count(b"\n")==b.count(b"\r\n"))
        b=b.replace(b"\r\n",b"\n")
    need(b"\r" not in b and all(x==9 or x==10 or 32<=x<=126 for x in b))
    return b[:-1].split(b"\n")
def armor_rows(rows,kind):
    need(5<=len(rows)<=128 and rows[0]==b"-----BEGIN PGP "+kind+b"-----" and rows[1]==b"" and rows[-1]==b"-----END PGP "+kind+b"-----")
    payload=rows[2:-2];checksum=rows[-2]
    need(bool(payload) and all(1<=len(x)<=76 and re.fullmatch(rb"[A-Za-z0-9+/]+={0,2}",x) is not None for x in payload))
    need(re.fullmatch(rb"=[A-Za-z0-9+/]{4}",checksum) is not None)
    full=b"".join(payload);raw=base64.b64decode(full,validate=True)
    need(base64.b64encode(raw)==full and base64.b64decode(checksum[1:],validate=True)==crc24(raw))
    return raw
def packet_rows(raw,cap):
    need(0<len(raw)<=cap);c=Cursor(raw);out=[]
    while not c.done():
        need(len(out)<8);h=c.one();need(h&0x80)
        if h&0x40:
            tag=h&63;l=c.one()
            if l<192:n=l
            elif l<224:n=(l-192)*256+c.one()+192
            else:
                need(l==255);n=num(c.take(4));need(n>=8384)
        else:
            tag=(h>>2)&15;w=h&3;need(w<3);n=num(c.take((1,2,4)[w]));need(w==0 or n>=(256 if w==1 else 65536))
        need(0<n<=cap);out.append((tag,c.take(n)))
    return out
def mpi(c,maxbits):
    bits=num(c.take(2));need(0<bits<=maxbits)
    b=c.take((bits+7)//8);v=num(b);need(v.bit_length()==bits);return v
def primary(b,fpr):
    c=Cursor(b);need(c.one()==4);created=num(c.take(4));need(c.one()==1)
    n=mpi(c,4096);e=mpi(c,32);need(c.done() and n.bit_length()==4096 and n&1==1 and e==65537)
    prefix=b"\x99"+be(len(b),2)+b
    need(hashlib.sha1(prefix).digest()==fpr);return n,e,created,prefix
def sp_rows(b):
    c=Cursor(b);out={}
    while not c.done():
        need(len(out)<32);l=c.one()
        if l<192:n=l
        elif l<255:n=(l-192)*256+c.one()+192
        else:n=num(c.take(4));need(n>=16320)
        need(1<=n<=4096);x=c.take(n);tag=x[0]
        need(not tag&128 and tag not in out);out[tag]=x[1:]
    return out
def sig_parts(b,typ):
    c=Cursor(b);need(c.take(4)==bytes((4,typ,1,10))) # SHA512 only, otherwise HOLD.
    nh=num(c.take(2));need(0<nh<=4096);h=sp_rows(c.take(nh));head=b[:c.i]
    nu=num(c.take(2));need(nu<=4096);u=sp_rows(c.take(nu));left=c.take(2)
    s=mpi(c,4096);need(c.done())
    return h,u,left,s,head
def emsa512(d):
    need(len(d)==64);t=bytes.fromhex("3051300d060960864801650304020305000440")+d
    return b"\x00\x01"+b"\xff"*(512-len(t)-3)+b"\x00"+t
def math_verify(n,e,s,d,left):
    need(0<s<n and len(d)==64 and len(left)==2 and d[:2]==left)
    need(hmac.compare_digest(be(pow(s,e,n),512),emsa512(d)))
def sig_digest(data,head):
    return hashlib.sha512(data+head+b"\x04\xff"+be(len(head),4)).digest()
def selfcert(armor,expected_sha,fpr,kat):
    global phase
    stage="xz" if kat else "ubuntu"
    phase="offline-"+stage+"-armor"
    need(hashlib.sha256(armor).hexdigest()==expected_sha)
    raw=armor_rows(lines(armor,8192),b"PUBLIC KEY BLOCK")
    phase="offline-"+stage+"-packets"
    a=packet_rows(raw,8192)
    need([x[0] for x in a]==([6,13,2,14,2] if kat else [6,13,2]))
    if not kat:need(len(raw)==1167 and hashlib.sha256(raw).hexdigest()=="5ebbeeb474034b1fa7e50abbe6f136e177fc826219e01f314b3623f7b3097e96")
    phase="offline-"+stage+"-primary"
    n,e,created,prefix=primary(a[0][1],fpr);uid=a[1][1]
    need(uid==(b"Lasse Collin <lasse.collin@tukaani.org>" if kat else b"Ubuntu Archive Automatic Signing Key (2018) <ftpmaster@ubuntu.com>"))
    phase="offline-"+stage+"-signature-shape"
    h,u,left,s,head=sig_parts(a[2][1],19)
    if not kat:
        need(set(h)=={2,27,11,21,22,30,23} and h[2]==be(1537196506,4) and h[27]==b"\x03" and set(u)=={16} and u[16]==fpr[-8:] and created==1537196506)
    data=prefix+b"\xb4"+be(len(uid),4)+uid
    phase="offline-"+stage+"-math"
    d=sig_digest(data,head);math_verify(n,e,s,d,left)
    if kat:
        phase="offline-xz-negative"
        altered=sig_digest(data+b"x",head)
        reject(lambda:math_verify(n,e,s,altered,altered[:2]))
        reject(lambda:math_verify(n,e,s^1,d,left))
        reject(lambda:math_verify(n,e,s,d,bytes((left[0]^1,left[1]))))
        reject(lambda:math_verify(n,e,n,d,left))
    return n,e,created
def cleartext(raw):
    r=lines(raw,1048576)
    need(len(r)>=8 and r[0]==b"-----BEGIN PGP SIGNED MESSAGE-----" and r[1]==b"Hash: SHA512" and r[2]==b"")
    marker=b"-----BEGIN PGP SIGNATURE-----"
    need(r.count(marker)==1)
    at=r.index(marker);need(3<at and at<=16384)
    return canonical_rows(r[3:at]),armor_rows(r[at:],b"SIGNATURE")
def canonical_rows(rows):
    body=[]
    for row in rows:
        need(len(row)<=65536)
        if row.startswith(b"- "):row=row[2:];need(row.startswith(b"-"))
        else:need(not row.startswith(b"-"))
        # Same canonical bytes feed signature and strictly parsed Release.
        body.append(row.rstrip(b" \t"))
    need(bool(body));return b"\r\n".join(body)
def verify_release(raw,key):
    canonical,sig=cleartext(raw);a=packet_rows(sig,8192);need(len(a)==1 and a[0][0]==2)
    h,u,left,s,head=sig_parts(a[0][1],1)
    need(set(h)=={2,33} and len(h[2])==4 and h[33]==b"\x04"+FPR and set(u) in (set(),{16}) and (16 not in u or u[16]==FPR[-8:]))
    n,e,created=key;when=num(h[2]);need(created<=when<=STAMP)
    math_verify(n,e,s,sig_digest(canonical,head),left)
    return canonical,when
def fields(b,sep):
    out={};folded=set();last=None;rows=b.split(sep);need(0<len(rows)<=65536)
    for line in rows:
        need(0<len(line)<=65536)
        if line.startswith(b" "):
            need(last is not None and len(out[last])<32768);out[last].append(line[1:]);continue
        m=re.fullmatch(rb"([A-Za-z0-9][A-Za-z0-9-]{0,63}):(?: (.*))?",line)
        need(m is not None);last=m[1];need(last.lower() not in folded and len(out)<256);folded.add(last.lower())
        out[last]=[m[2] or b""]
    return out
def scalar(f,k):
    need(k in f and len(f[k])==1 and bool(f[k][0]))
    return f[k][0]
def epoch(b):
    need(re.fullmatch(rb"(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [0-9]{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} (UTC|GMT)",b) is not None)
    # Explicit English finite month/day grammar, no locale-dependent parser.
    m=re.fullmatch(rb"([A-Za-z]{3}), ([0-9]{1,2}) ([A-Za-z]{3}) ([0-9]{4}) ([0-9]{2}):([0-9]{2}):([0-9]{2}) (UTC|GMT)",b)
    months=b"JanFebMarAprMayJunJulAugSepOctNovDec";month=months.index(m[3])//3+1
    dt=datetime.datetime(int(m[4]),month,int(m[2]),int(m[5]),int(m[6]),int(m[7]),tzinfo=datetime.timezone.utc)
    need(m[1]==(b"Mon",b"Tue",b"Wed",b"Thu",b"Fri",b"Sat",b"Sun")[dt.weekday()])
    return (dt-datetime.datetime(1970,1,1,tzinfo=datetime.timezone.utc))//datetime.timedelta(seconds=1)
def checksum_rows(f,field,nhex,path_mode):
    need(field in f and f[field][0]==b"" and 1<=len(f[field])-1<=32767)
    out={}
    for row in f[field][1:]:
        m=re.fullmatch(rb"[ ]*([0-9a-f]{"+str(nhex).encode()+rb"}) +(0|[1-9][0-9]{0,11}) +([A-Za-z0-9][A-Za-z0-9_+./~-]{0,255})",row)
        need(m is not None)
        name=m[3];need(name not in out and all(x not in (b"",b".",b"..") for x in name.split(b"/")) and (path_mode or b"/" not in name))
        out[name]=(int(m[2]),m[1].decode("ascii"))
    return out
def release_info(canonical,when):
    f=fields(canonical,b"\r\n")
    for x,y in ((b"Origin",b"Ubuntu"),(b"Label",b"Ubuntu"),(b"Suite",b"resolute-security"),(b"Codename",b"resolute")):need(scalar(f,x)==y)
    need(b"main" in scalar(f,b"Components").split(b" ") and b"amd64" in scalar(f,b"Architectures").split(b" "))
    date=epoch(scalar(f,b"Date"));until=epoch(scalar(f,b"Valid-Until"));need(date<=when<=STAMP<=until)
    rows=checksum_rows(f,b"SHA256",64,True);p=b"main/source/Sources.gz";need(p in rows and 0<rows[p][0]<=16*1048576)
    return rows[p],rows.get(b"main/source/Sources"),date,until
def unzip(raw,cap):
    d=zlib.decompressobj(31);out=bytearray()
    for off in range(0,len(raw),65536):
        remaining();need(not d.eof)
        out.extend(d.decompress(raw[off:off+65536],cap-len(out)+1));need(len(out)<=cap and not d.unconsumed_tail and not d.unused_data)
    need(d.eof and not d.unconsumed_tail and not d.unused_data)
    return bytes(out)
def stanzas(raw):
    need(0<len(raw)<=128*1048576 and raw.endswith(b"\n\n") and b"\x00" not in raw and b"\r" not in raw)
    raw.decode("utf-8","strict")
    targets={b"glibc":(b"2.43-2ubuntu2.8",b"pool/main/g/glibc",b"2.43",b"2ubuntu2.8"),b"xz-utils":(b"5.8.3-1ubuntu0.1",b"pool/main/x/xz-utils",b"5.8.3",b"1ubuntu0.1")}
    out={};at=0;count=0
    while at<len(raw):
        remaining();end=raw.find(b"\n\n",at);need(0<end-at<=1048576 and count<100000);count+=1
        f=fields(raw[at:end],b"\n");at=end+2
        pkg=scalar(f,b"Package");version=scalar(f,b"Version")
        if pkg not in targets or version!=targets[pkg][0]:continue
        need(pkg not in out);v,d,up,rev=targets[pkg];need(scalar(f,b"Directory")==d)
        sha=checksum_rows(f,b"Checksums-Sha256",64,False);md5=checksum_rows(f,b"Files",32,False)
        names={pkg+b"_"+v+b".dsc",pkg+b"_"+up+b".orig.tar.xz",pkg+b"_"+up+b"-"+rev+b".debian.tar.xz"}
        optional=pkg+b"_"+up+b".orig.tar.xz.asc"
        need(set(sha)==names or (pkg==b"glibc" and set(sha)==names|{optional}))
        need(set(md5)==set(sha) and all(0<sha[k][0] and md5[k][0]==sha[k][0] for k in sha))
        if b"Checksums-Sha1" in f:
            sh1=checksum_rows(f,b"Checksums-Sha1",40,False);need(set(sh1)==set(sha) and all(sh1[k][0]==sha[k][0] for k in sha))
        out[pkg]=(v,tuple(sorted(sha.items())))
    need(set(out)==set(targets));return out
def reject(fn):
    try:fn()
    except (Refused,ValueError,zlib.error):return
    raise Refused()
def offline_index_controls():
    one=b"Origin: Ubuntu\r\nLabel: Ubuntu\r\nSuite: resolute-security\r\nCodename: resolute\r\nComponents: main\r\nArchitectures: amd64\r\nDate: Sun, 13 Dec 2026 00:00:00 UTC\r\nValid-Until: Tue, 15 Dec 2026 00:00:00 UTC\r\nSHA256:\r\n "+b"1"*64+b" 3 main/source/Sources.gz"
    need(release_info(one,STAMP-1)[0]==(3,"1"*64))
    reject(lambda:release_info(one.replace(b"Sources.gz",b"Sources.xz"),STAMP-1))
    reject(lambda:release_info(one.replace(b"Valid-Until:",b"Unknown:"),STAMP-1))
    reject(lambda:release_info(one.replace(b"Suite: resolute-security",b"Suite: resolute"),STAMP-1))
    reject(lambda:release_info(one+b"\r\n "+b"1"*64+b" 3 main/source/Sources.gz",STAMP-1))
    def fixture(pkg,v,d,up,rev):
        names=(pkg+b"_"+v+b".dsc",pkg+b"_"+up+b".orig.tar.xz",pkg+b"_"+up+b"-"+rev+b".debian.tar.xz")
        return b"Package: "+pkg+b"\nVersion: "+v+b"\nDirectory: "+d+b"\nFiles:\n"+b"".join(b" "+b"2"*32+b" 3 "+k+b"\n" for k in names)+b"Checksums-Sha256:\n"+b"".join(b" "+b"1"*64+b" 3 "+k+b"\n" for k in names)+b"\n"
    a=fixture(b"glibc",b"2.43-2ubuntu2.8",b"pool/main/g/glibc",b"2.43",b"2ubuntu2.8")
    b=fixture(b"xz-utils",b"5.8.3-1ubuntu0.1",b"pool/main/x/xz-utils",b"5.8.3",b"1ubuntu0.1")
    need(len(stanzas(a+b))==2)
    reject(lambda:stanzas(a));reject(lambda:stanzas(a+b+a))
    reject(lambda:stanzas((a+b).replace(b"Directory: pool/main/g/glibc",b"Directory: pool/main/g/other")))
    reject(lambda:stanzas((a+b).replace(b" 3 glibc_2.43.orig.tar.xz",b" 0 glibc_2.43.orig.tar.xz")))
# Exact selected custody helpers from the peer-reviewed actual Fedora gzip provider lane.
# No external program or new module load; current standard stock local member/ELF/map parity only.
PYEXE="/usr/bin/python3.14"
GZIPMOD="/usr/lib/python3.14/lib-dynload/zlib.cpython-314-x86_64-linux-gnu.so"
GZIPALIAS="/usr/lib/x86_64-linux-gnu/libz.so.1"
GZIPLIB="/usr/lib/x86_64-linux-gnu/libz.so.1.3.1"
MAX_OPEN=128*1048576
MAX_COMPRESSED=16*1048576
providerOwners=[]
providerFacts={}
providerAliases={}
providerMaps=None
gzipProvider=None
def pfacts(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid,st.st_nlink,st.st_size,st.st_ctime_ns,st.st_mtime_ns)
def protected(path,leaflink=False):
    need(path.startswith("/") and os.path.normpath(path)==path,"provider-path")
    parts=path.split("/")[1:]
    for i in range(len(parts)+1):
        q="/"+"/".join(parts[:i]);s=os.lstat(q)
        link=leaflink and i==len(parts)
        need(s.st_uid==0 and s.st_gid==0 and (link or not s.st_mode&0o022),"provider-owner")
        if link:need(stat.S_ISLNK(s.st_mode),"provider-alias")
        else:
            need(not stat.S_ISLNK(s.st_mode) and (i==len(parts) or stat.S_ISDIR(s.st_mode)),"provider-parent")
            need(not any(x in ("system.posix_acl_access","system.posix_acl_default","security.capability") for x in os.listxattr(q,follow_symlinks=False)),"provider-acl")
    return s
def stock_read(path,cap):
    remaining()
    before=protected(path)
    need(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and 0<before.st_size<=cap,"provider-file")
    o={"fd":None,"attempt":False,"path":path};providerOwners.append(o)
    o["attempt"]=True
    try:
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    except OSError:
        o["attempt"]=False;raise
    o["fd"]=fd
    try:
        need(pfacts(os.fstat(fd))==pfacts(before),"provider-open-parity")
        raw=bytearray()
        while len(raw)<before.st_size:
            remaining();b=os.read(fd,min(65536,before.st_size-len(raw)))
            need(bool(b),"provider-short");raw.extend(b)
        need(not os.read(fd,1) and pfacts(os.fstat(fd))==pfacts(before),"provider-eof")
    finally:
        os.close(fd);o["fd"]=None;o["attempt"]=False
    need(pfacts(protected(path))==pfacts(before),"provider-named-parity")
    pin=(pfacts(before),hashlib.sha256(raw).hexdigest())
    if path in providerFacts:need(providerFacts[path]==pin,"provider-recheck")
    else:providerFacts[path]=pin
    return bytes(raw)
def member(path,packages,cap):
    raw=stock_read(path,cap)
    rel=path[1:]
    candidates=[]
    for pkg in packages:
        base="/var/lib/dpkg/info/"+pkg
        try:os.lstat(base+".md5sums")
        except FileNotFoundError:continue
        candidates.append(base)
    need(len(candidates)==1,"provider-package-record")
    base=candidates[0]
    rows=stock_read(base+".md5sums",2*1048576).decode("ascii","strict").splitlines()
    hits=[r for r in rows if r.endswith("  "+rel)]
    need(len(hits)==1 and re.fullmatch(r"[0-9a-f]{32}  "+re.escape(rel),hits[0]) is not None and
         hashlib.md5(raw,usedforsecurity=False).hexdigest()==hits[0][:32],"provider-package-md5")
    roster=stock_read(base+".list",2*1048576).decode("utf-8","strict").splitlines()
    need(roster.count(path)==1,"provider-package-member")
    return raw
def elf_dependencies(raw,allowed,soname=None):
    need(len(raw)>=64 and raw[:7]==b"\x7fELF\x02\x01\x01","provider-elf")
    e=struct.unpack_from("<16sHHIQQQIHHHHHH",raw,0)
    need(e[1]==3 and e[2]==62 and e[3]==1 and e[8]==64 and e[9]==56 and 0<e[10]<=128 and e[5]+56*e[10]<=len(raw),"provider-elf-header")
    rows=[struct.unpack_from("<IIQQQQQQ",raw,e[5]+56*i) for i in range(e[10])]
    loads=[r for r in rows if r[0]==1]
    dyn=[r for r in rows if r[0]==2]
    need(loads and len(dyn)==1 and not any(r[0]==3 for r in rows),"provider-elf-roster")
    for r in loads:
        need(r[5]<=r[6] and r[2]+r[5]<=len(raw) and r[3]+r[6]<1<<64 and not (r[1]&3==3),"provider-elf-load")
    def mapped(a,n):
        hits=[r for r in loads if a<r[3]+r[6] and r[3]<a+n]
        need(len(hits)==1 and hits[0][3]<=a and a+n<=hits[0][3]+hits[0][5],"provider-elf-map")
        return hits[0][2]+a-hits[0][3]
    d=dyn[0];n=d[5]
    need(0<n<=65536 and n%16==0 and d[2]==mapped(d[3],n),"provider-elf-dynamic")
    tags={}
    for off in range(d[2],d[2]+n,16):
        t,v=struct.unpack_from("<qQ",raw,off)
        if t==0:break
        need(t not in (15,29,0x6ffffefb,0x6ffffefc,0x7ffffffd,0x7fffffff),"provider-elf-search")
        tags.setdefault(t,[]).append(v)
    else:raise Refused("provider-elf-terminator")
    need(len(tags.get(5,[]))==len(tags.get(10,[]))==1,"provider-elf-strtab")
    a=tags[5][0];n=tags[10][0]
    need(0<n<=1048576,"provider-elf-strtab")
    off=mapped(a,n);strings=raw[off:off+n];deps=[]
    for v in tags.get(1,[]):
        need(v<n,"provider-elf-name")
        end=strings.find(b"\0",v,min(n,v+128));need(end>v,"provider-elf-name")
        deps.append(strings[v:end].decode("ascii","strict"))
    need(len(deps)==len(set(deps)) and set(deps)==set(allowed),"provider-elf-dependencies")
    if soname is not None:
        need(len(tags.get(14,[]))==1 and tags[14][0]<n,"provider-elf-soname")
        v=tags[14][0];end=strings.find(b"\0",v,min(n,v+128))
        need(end>v and strings[v:end]==soname.encode("ascii"),"provider-elf-soname")
def own_maps():
    # Own-process kernel metadata only. No addresses, path names or rows emitted.
    path="/proc/self/maps"
    o={"fd":None,"attempt":False,"path":path};providerOwners.append(o)
    o["attempt"]=True
    try:fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    except OSError:
        o["attempt"]=False;raise
    o["fd"]=fd
    try:
        need(stat.S_ISREG(os.fstat(fd).st_mode),"provider-map-kind")
        data=bytearray()
        while True:
            remaining();b=os.read(fd,min(65536,1048577-len(data)))
            if not b:break
            data.extend(b);need(len(data)<=1048576,"provider-maps-cap")
    finally:
        os.close(fd);o["fd"]=None;o["attempt"]=False
    out={}
    for row in data.decode("ascii","strict").splitlines():
        m=re.fullmatch(r"[0-9a-f]+-[0-9a-f]+ +([r-][w-][x-][ps]) +[0-9a-f]+ +([0-9a-f]+):([0-9a-f]+) +([0-9]+)(?: +(.*))?",row)
        need(m is not None,"provider-map-row")
        perms,maj,minor,ino,name=m.groups()
        need(not ("w" in perms and "x" in perms),"provider-map-wx")
        if not name or name.startswith("["):
            if "x" in perms:need(name in ("[vdso]","[vsyscall]"),"provider-map-anon-exec")
            continue
        need(name.startswith("/") and not name.endswith(" (deleted)") and int(ino)>0,"provider-map-path")
        item=(os.makedev(int(maj,16),int(minor,16)),int(ino))
        need(name not in out or out[name]==item,"provider-map-identity")
        out[name]=item
    need(len(out)<=256,"provider-map-roster")
    return out
def provider_recheck():
    for p,(facts,_) in tuple(providerFacts.items()):
        stock_read(p,facts[6])
    for p,(facts,raw,target) in providerAliases.items():
        need(pfacts(protected(p,True))==facts and os.readlink(p)==raw and os.path.dirname(p)+"/"+raw==target,"provider-alias-recheck")
    try:os.lstat("/etc/ld.so.preload")
    except FileNotFoundError:pass
    else:raise Refused("provider-preload")
    need(own_maps()==providerMaps,"provider-map-recheck")
def elf_python_zlib(raw):
    need(len(raw)>=64 and raw[:7]==b"\x7fELF\x02\x01\x01","provider-elf")
    e=struct.unpack_from("<16sHHIQQQIHHHHHH",raw,0)
    need(e[1] in (2,3) and e[2]==62 and e[3]==1 and e[8]==64 and e[9]==56 and 0<e[10]<=128 and e[5]+56*e[10]<=len(raw),"provider-elf-header")
    rows=[struct.unpack_from("<IIQQQQQQ",raw,e[5]+56*i) for i in range(e[10])]
    loads=[r for r in rows if r[0]==1]
    dyn=[r for r in rows if r[0]==2]
    interps=[r for r in rows if r[0]==3]
    need(loads and len(dyn)==1 and len(interps)==1,"gzip-python-elf-roster")
    interp=interps[0];literal=b"/lib64/ld-linux-x86-64.so.2\0"
    need(interp[5]==len(literal) and interp[2]+interp[5]<=len(raw) and raw[interp[2]:interp[2]+interp[5]]==literal,"gzip-python-interpreter")
    for r in loads:
        need(r[5]<=r[6] and r[2]+r[5]<=len(raw) and r[3]+r[6]<1<<64 and not (r[1]&3==3),"provider-elf-load")
    def mapped(a,n):
        hits=[r for r in loads if a<r[3]+r[6] and r[3]<a+n]
        need(len(hits)==1 and hits[0][3]<=a and a+n<=hits[0][3]+hits[0][5],"provider-elf-map")
        return hits[0][2]+a-hits[0][3]
    d=dyn[0];n=d[5]
    need(0<n<=65536 and n%16==0 and d[2]==mapped(d[3],n),"provider-elf-dynamic")
    tags={}
    for off in range(d[2],d[2]+n,16):
        t,v=struct.unpack_from("<qQ",raw,off)
        if t==0:break
        need(t not in (15,29,0x6ffffefb,0x6ffffefc,0x7ffffffd,0x7fffffff),"provider-elf-search")
        tags.setdefault(t,[]).append(v)
    else:raise Refused("provider-elf-terminator")
    need(len(tags.get(5,[]))==len(tags.get(10,[]))==1,"provider-elf-strtab")
    a=tags[5][0];n=tags[10][0]
    need(0<n<=1048576,"provider-elf-strtab")
    off=mapped(a,n);strings=raw[off:off+n];deps=[]
    for v in tags.get(1,[]):
        need(v<n,"provider-elf-name")
        end=strings.find(b"\0",v,min(n,v+128));need(end>v,"provider-elf-name")
        deps.append(strings[v:end].decode("ascii","strict"))
    # Selected direct provider relation, not a new complete interpreter closure.
    need(len(deps)==len(set(deps)) and "libz.so.1" in deps,"gzip-python-direct-needed")

def gzip_decompress(raw,n,digest):
    need(gzipProvider is not None and 0<n<=MAX_OPEN and 18<=len(raw)<=MAX_COMPRESSED and raw[:3]==b"\x1f\x8b\x08" and not raw[3]&0xe0,"gzip-frame")
    dec=gzipProvider.decompressobj(wbits=31)
    body=bytearray();pos=0;calls=0;tail=b""
    while not dec.eof:
        remaining();calls+=1;need(calls<=4096,"gzip-progress")
        if tail:chunk=tail
        elif pos<len(raw):chunk=raw[pos:pos+65536];pos+=len(chunk)
        else:chunk=b""
        cap=min(65536,n+1-len(body));need(cap>0,"gzip-open-cap")
        try:b=dec.decompress(chunk,cap)
        except gzipProvider.error:raise Refused("gzip-invalid")
        tail=dec.unconsumed_tail
        need(type(b) is bytes and len(b)<=cap and type(tail) is bytes and len(tail)<=len(chunk) and (not tail or chunk.endswith(tail)),"gzip-output")
        body.extend(b);need(len(body)<=n,"gzip-open-cap")
        need(bool(b) or len(tail)<len(chunk) or dec.eof,"gzip-progress")
        need(not dec.unused_data,"gzip-trailing")
    need(not tail and not dec.unconsumed_tail and not dec.unused_data and pos==len(raw),"gzip-trailing")
    need(len(body)==n and hashlib.sha256(body).hexdigest()==digest,"gzip-open-digest")
    remaining()
    return bytes(body)


def builtin_module_exact():
    need(BUILTIN_PROVIDER_APPROVED and sys.meta_path==[importlib.machinery.BuiltinImporter,importlib.machinery.FrozenImporter,importlib.machinery.PathFinder],"gzip-finders")
    need(sys.path==["/usr/lib/python314.zip","/usr/lib/python3.14","/usr/lib/python3.14/lib-dynload"],"gzip-python-path")
    need("zlib" in sys.builtin_module_names and type(zlib) is type(sys) and sys.modules.get("zlib") is zlib,"gzip-builtin-register")
    spec=zlib.__spec__
    need(spec is not None and spec.name=="zlib" and spec.origin=="built-in" and spec.loader is importlib.machinery.BuiltinImporter and zlib.__loader__ is importlib.machinery.BuiltinImporter and not hasattr(zlib,"__file__"),"gzip-builtin-loaded")
    # Existing exact diagnosis, no alternate shared provider or load fallback.
    need(stat.S_ISDIR(protected(os.path.dirname(GZIPMOD)).st_mode),"gzip-module-parent")
    try:os.lstat(GZIPMOD)
    except FileNotFoundError:pass
    else:raise Refused("gzip-fixed-extension-present")
    return (id(zlib),id(spec))
def builtin_provider_metadata():
    global providerMaps,gzipProvider,phase
    identity=builtin_module_exact()
    if providerMaps is None:
        phase="offline-builtin-stock-custody"
        before=own_maps()
        alias=protected(GZIPALIAS,True);literal=os.readlink(GZIPALIAS)
        need(literal=="libz.so.1.3.1" and os.path.dirname(GZIPALIAS)+"/"+literal==GZIPLIB,"gzip-alias")
        providerAliases[GZIPALIAS]=(pfacts(alias),literal,GZIPLIB)
        elf_dependencies(member(GZIPLIB,("zlib1g:amd64",),4*1048576),("libc.so.6",),"libz.so.1")
        elf_python_zlib(member(PYEXE,("python3.14-minimal","python3.14-minimal:amd64"),16*1048576))
        phase="offline-builtin-map-parity"
        need(before.get(PYEXE)==providerFacts[PYEXE][0][:2] and before.get(GZIPLIB)==providerFacts[GZIPLIB][0][:2] and [q for q in before if re.fullmatch(r"libz\.so(?:\..*)?",os.path.basename(q))]==[GZIPLIB] and GZIPMOD not in before,"gzip-mapped-fixed")
        need(own_maps()==before and builtin_module_exact()==identity,"gzip-module-map-parity")
        providerMaps=before;gzipProvider=zlib
        need(zlib.MAX_WBITS==15 and zlib.ZLIB_RUNTIME_VERSION=="1.3.1","gzip-runtime-version")
        provider_recheck()
        phase="offline-builtin-gzip-provider-kat"
        # Exact previously actual independent Fedora RFC1952/RFC1951 stored-block KAT and five negatives.
        fixture=bytes.fromhex("1f8b08000000000000ff010300fcff616263c241243503000000")
        digest=hashlib.sha256(b"abc").hexdigest()
        need(gzip_decompress(fixture,3,digest)==b"abc","gzip-kat")
        badcases=((fixture+fixture,3),(fixture+b"x",3),(fixture[:-1],3),(fixture[:-8]+bytes([fixture[-8]^1])+fixture[-7:],3),(fixture,2))
        for bad,n in badcases:
            try:gzip_decompress(bad,n,digest)
            except Refused as e:need(len(e.args)==1 and e.args[0] in ("gzip-trailing","gzip-invalid","gzip-progress","gzip-open-cap","gzip-open-digest"),"gzip-kat-negative-reason")
            else:raise Refused("gzip-kat-negative")
        phase="offline-builtin-post-custody"
        provider_recheck()
        need(builtin_module_exact()==identity)
    else:
        need(gzipProvider is zlib and zlib.MAX_WBITS==15 and zlib.ZLIB_RUNTIME_VERSION=="1.3.1")
        provider_recheck();need(builtin_module_exact()==identity)
    return (identity,providerFacts[PYEXE],providerFacts[GZIPLIB],providerAliases[GZIPALIAS],zlib.ZLIB_RUNTIME_VERSION)
def provider_closed():
    return all(not o["attempt"] and o["fd"] is None for o in providerOwners)
def provider_metadata():
    need(sys.executable=="/usr/bin/python3.14" and sys.version_info[:2]==(3,14) and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1)
    rows=[]
    # Current standard hosted implementation metadata, not signed vendor provenance.
    for name in ("_hashlib","_ssl"):
        m=sys.modules.get(name);need(m is not None)
        path=getattr(m,"__file__",None)
        need(type(path) is str and re.fullmatch(r"/usr/lib/python3\.14/lib-dynload/"+re.escape(name)+r"\.cpython-314-x86_64-linux-gnu\.so",path) is not None)
        for p in ("/","/usr","/usr/lib","/usr/lib/python3.14","/usr/lib/python3.14/lib-dynload",path):
            s=os.lstat(p);need(s.st_uid==0 and not s.st_mode&0o022 and (stat.S_ISREG(s.st_mode) if p==path else stat.S_ISDIR(s.st_mode)))
        s=os.stat(path,follow_symlinks=False);rows.append((name,path,s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns))
    rows.append(builtin_provider_metadata())
    return tuple(rows)
def offline():
    global CONTEXT,phase
    phase="offline-provider-initial"
    rows=provider_metadata()
    phase="offline-sha512"
    need(hashlib.sha512(b"abc").hexdigest()=="ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f")
    phase="offline-sha256"
    need(hashlib.sha256(b"abc").hexdigest()=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    phase="offline-sha1"
    need(hashlib.sha1(b"abc").hexdigest()=="a9993e364706816aba3e25717850c26c9cd0d89d")
    selfcert(KAT_ARMOR,"7b44485541eefe7cecb8bcf30682904bb6c3d70aae21bbfffc5fca742cb6f56f",bytes.fromhex("3690c240ce51b4670d30ad1c38ee757d69184620"),True)
    key=selfcert(KEY_ARMOR,"2a3cc57ab6b47626b496a101c29af6dfe54d54d03d613f2326b9f2a30a15c39b",FPR,False)
    phase="offline-rfc-canonical"
    # RFC9580 Appendix A.6 canonical transcript only; v6/Ed25519 never accepted by actual parser.
    v6rows=[b"What we need from the grocery store:",b"",b"- - tofu",b"- - vegetables",b"- - noodles",b""]
    salt=bytes.fromhex("76495f50218890f7f5e2ee3c1822514f70500f551d86e5c921e404e34a53fbac")
    tail=bytes.fromhex("06011b0a0000002905826398a363222106cb186c4f0609a697e4d52dfa6c722b0c1f1e27c18a56708f6525ec27bad9acc906ff00000031")
    need(hashlib.sha512(salt+canonical_rows(v6rows)+tail).hexdigest()=="69365bf44a97af1f0844f1f6ab83fdf6b36f26692efaa621a8aac91c4e29ea07e894cabc6e2f20eedfce6c03b89141a2cc7cbe245e6e7a5654addbec5000b89b")
    phase="offline-cleartext-controls"
    # Synthetic complete narrow v4 armor/framing controls.
    fake=b"-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA512\n\nA \t\n- -B\n\n-----BEGIN PGP SIGNATURE-----\n\nYWJj\n="+base64.b64encode(crc24(b"abc"))+b"\n-----END PGP SIGNATURE-----\n"
    expected=(b"A\r\n-B\r\n",b"abc")
    need(cleartext(fake)==expected and cleartext(fake.replace(b"\n",b"\r\n"))==expected)
    reject(lambda:cleartext(fake.replace(b"- -B",b"-B")))
    reject(lambda:cleartext(fake.replace(b"A \t",b"A\r")))
    reject(lambda:cleartext(fake+b"x\n"))
    phase="offline-gzip-controls"
    gz=bytes.fromhex("1f8b08000000000000034b4c4a0600c241243503000000")
    need(unzip(gz,3)==b"abc")
    reject(lambda:unzip(gz+gz,6));reject(lambda:unzip(gz[:-1],3));reject(lambda:unzip(gz,2))
    phase="offline-index-controls"
    offline_index_controls()
    phase="offline-tls-context"
    # One private context; only strengthen an explicitly known lower/unset floor.
    CONTEXT=ssl.create_default_context()
    need(CONTEXT.check_hostname and CONTEXT.verify_mode==ssl.CERT_REQUIRED)
    phase="offline-tls-floor"
    old=CONTEXT.minimum_version;before=context_tuple(CONTEXT)
    if old in (ssl.TLSVersion.MINIMUM_SUPPORTED,ssl.TLSVersion.SSLv3,ssl.TLSVersion.TLSv1,ssl.TLSVersion.TLSv1_1):
        need(CONTEXT.maximum_version in (ssl.TLSVersion.MAXIMUM_SUPPORTED,ssl.TLSVersion.TLSv1_2,ssl.TLSVersion.TLSv1_3))
        CONTEXT.minimum_version=ssl.TLSVersion.TLSv1_2
        expected=ssl.TLSVersion.TLSv1_2
    else:
        need(old in (ssl.TLSVersion.TLSv1_2,ssl.TLSVersion.TLSv1_3));expected=old
    phase="offline-context-provider-parity"
    need(CONTEXT.minimum_version==expected and context_tuple(CONTEXT)==before and provider_metadata()==rows)
    return key,rows,(expected,before)
def context_tuple(c):
    return (c.maximum_version,c.options,c.verify_flags,c.security_level,c.protocol,c.verify_mode,c.check_hostname)
def context_recheck(expected,rows):
    need((CONTEXT.minimum_version,context_tuple(CONTEXT))==expected and CONTEXT.check_hostname and CONTEXT.verify_mode==ssl.CERT_REQUIRED and provider_metadata()==rows)
# Strict finite public API collection metadata; no source URL dereference.
API_ORIGIN="https://api.launchpad.net/1.0/"
ARCHIVE=API_ORIGIN+"ubuntu/+archive/primary"
SERIES=API_ORIGIN+"ubuntu/resolute"
def bounded_json(raw):
    need(type(raw) is bytes and 0<len(raw)<=1048576 and not raw.startswith(b"\xef\xbb\xbf"))
    depth=0;quoted=False;escape=False
    for i,c in enumerate(raw):
        if i%65536==0:remaining()
        if quoted:
            if escape:escape=False
            elif c==92:escape=True
            elif c==34:quoted=False
        elif c==34:quoted=True
        elif c in (91,123):depth+=1;need(depth<=32)
        elif c in (93,125):depth-=1;need(depth>=0)
    need(not quoted and not escape and depth==0)
    def pairs(rows):
        need(len(rows)<=128);out={}
        for k,v in rows:
            need(type(k) is str and 0<len(k)<=128 and k not in out);out[k]=v
        return out
    def number(v):
        need(re.fullmatch(r"-?(0|[1-9][0-9]{0,17})",v) is not None)
        return int(v)
    def bad(v):raise Refused("json-number")
    top=json.loads(raw.decode("utf-8","strict"),object_pairs_hook=pairs,parse_int=number,parse_float=bad,parse_constant=bad)
    todo=[top];nodes=0
    while todo:
        x=todo.pop();nodes+=1;need(nodes<=8192)
        if type(x) is dict:todo.extend(x.values())
        elif type(x) is list:need(len(x)<=64);todo.extend(x)
        elif type(x) is str:need(len(x)<=8192 and not any(0xd800<=ord(y)<=0xdfff for y in x))
        else:need(type(x) in (int,bool,type(None)))
    return top
def pub_epoch(v):
    need(type(v) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|\+00:00)",v) is not None)
    d=datetime.datetime.fromisoformat(v.replace("Z","+00:00"));need(d.utcoffset()==datetime.timedelta(0))
    # Preserve exact published fractional timestamp for finite output rather than rounding.
    return d
def pub_date(row,k,required=False):
    v=row.get(k)
    if v is None:need(not required);return None
    return pub_epoch(v)
def official_ref(v,prefix,pattern,optional=False):
    if v is None:need(optional);return None
    need(type(v) is str and v.startswith(prefix))
    tail=v[len(prefix):];need(re.fullmatch(pattern,tail) is not None)
    return tail
def collection(raw):
    x=bounded_json(raw);need(type(x) is dict)
    need(type(x.get("start")) is int and x["start"]==0 and type(x.get("total_size")) is int and 0<=x["total_size"]<=8)
    need(x.get("next_collection_link") is None and x.get("prev_collection_link") is None)
    need(type(x.get("entries")) is list and len(x["entries"])==x["total_size"])
    out=[];seen=set();stamp=datetime.datetime.fromtimestamp(STAMP,datetime.timezone.utc)
    for row in x["entries"]:
        remaining();need(type(row) is dict)
        need(row.get("source_package_name")=="glibc" and row.get("source_package_version")=="2.43-2ubuntu2.8" and row.get("component_name")=="main")
        need(row.get("distro_series_link")==SERIES and row.get("archive_link")==ARCHIVE)
        sid=official_ref(row.get("self_link"),ARCHIVE+"/+sourcepub/",r"[1-9][0-9]{0,17}")
        need(sid not in seen);seen.add(sid)
        pocket=row.get("pocket");status=row.get("status")
        need(pocket in ("Security","Updates") and status in ("Pending","Published","Superseded","Deleted","Obsolete"))
        published=pub_date(row,"date_published",True);created=pub_date(row,"date_created",True)
        need(created<=published<=stamp)
        removed=pub_date(row,"date_removed");superseded=pub_date(row,"date_superseded")
        need((removed is None or removed>=published) and (superseded is None or superseded>=published))
        # Public signer person reference is a bounded official account slug, not a key identity.
        signer=official_ref(row.get("package_signer_link"),API_ORIGIN+"~",r"[a-z0-9][a-z0-9+.-]{0,63}",True)
        upload=row.get("packageupload_link")
        if upload is not None:
            # Package upload API schema doesn't document a canonical full resource path here.
            # Only count recognized official host/path reference, never emit or dereference it.
            need(type(upload) is str and upload.startswith(API_ORIGIN) and re.fullmatch(r"[A-Za-z0-9+._~/-]{1,256}",upload[len(API_ORIGIN):]) is not None and all(p not in ("",".","..") for p in upload[len(API_ORIGIN):].split("/")))
        copied=row.get("copied_from_archive_link")
        if copied is not None:
            need(type(copied) is str and copied.startswith(API_ORIGIN) and re.fullmatch(r"[A-Za-z0-9+._~/-]{1,256}",copied[len(API_ORIGIN):]) is not None and all(p not in ("",".","..") for p in copied[len(API_ORIGIN):].split("/")))
        out.append((sid,pocket,status,created.isoformat(),published.isoformat(),removed.isoformat() if removed is not None else "absent",superseded.isoformat() if superseded is not None else "absent",signer or "absent",upload is not None,copied is not None))
    return tuple(sorted(out,key=lambda r:int(r[0])))
def metadata_controls():
    row={"source_package_name":"glibc","source_package_version":"2.43-2ubuntu2.8","component_name":"main","distro_series_link":SERIES,"archive_link":ARCHIVE,"self_link":ARCHIVE+"/+sourcepub/1","pocket":"Security","status":"Published","date_created":"2026-12-08T00:00:00Z","date_published":"2026-12-08T01:00:00Z","date_removed":None,"date_superseded":None,"package_signer_link":API_ORIGIN+"~example","packageupload_link":None,"copied_from_archive_link":None}
    top={"start":0,"total_size":1,"entries":[row]}
    def enc(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
    need(len(collection(enc(top)))==1 and collection(enc(top))[0][0]=="1")
    reject(lambda:collection(enc(dict(top,total_size=2))))
    reject(lambda:collection(enc(dict(top,next_collection_link="https://example.invalid/"))))
    reject(lambda:collection(enc({"start":0,"total_size":2,"entries":[row,row]})))
    reject(lambda:collection(enc(dict(top,entries=[dict(row,source_package_version="wrong")]))))
    reject(lambda:collection(enc(dict(top,entries=[dict(row,self_link="https://example.invalid/1")]))))
    reject(lambda:collection(enc(dict(top,entries=[dict(row,date_published="2026-12-15T00:00:00Z")]))))
    reject(lambda:bounded_json(b'{"start":0,"start":0}'))
    reject(lambda:bounded_json(b'{"x":1.0}'))
    reject(lambda:bounded_json(b"["*33+b"0"+b"]"*33))
SECURITY_ROW=("19024843","Security","Superseded","2026-12-08T17:42:35.099203+00:00","2026-12-08T17:45:10.124599+00:00","2026-12-25T00:10:34.335302+00:00","2026-12-23T21:49:08.719523+00:00","mdeslaur",False,True)
def security_record(raw):
    x=bounded_json(raw);need(type(x) is dict)
    wrapped=b'{"start":0,"total_size":1,"entries":['+raw+b']}'
    need(collection(wrapped)==(SECURITY_ROW,))
    need("copied_from_archive_link" in x and "packageupload_link" in x and x["packageupload_link"] is None)
    c=x["copied_from_archive_link"];need(type(c) is str and c.startswith(API_ORIGIN))
    tail=c[len(API_ORIGIN):]
    need(re.fullmatch(r"(?:(?:~[a-z0-9][a-z0-9+.-]{0,63}/)?ubuntu/\+archive/[a-z0-9][a-z0-9+.-]{0,63})",tail) is not None)
    # No other archive is presumed public or followed; no copy URI is emitted.
    return "primary" if c==ARCHIVE else "other-official-reference-unproved"
def classify_value(row,key,want,date=False):
    if key not in row:return "missing"
    v=row[key]
    if v is None:return "match" if want is None else "null"
    if type(v) is not str:return "wrong-type"
    if want is None:return "wrong-value"
    if date:
        try:v=pub_epoch(v).isoformat()
        except ValueError:return "wrong-format"
    return "match" if v==want else "wrong-value"
def classify_copy(row):
    if "copied_from_archive_link" not in row:return "missing"
    c=row["copied_from_archive_link"]
    if c is None:return "null"
    if type(c) is not str:return "wrong-type"
    if not c.startswith(API_ORIGIN):return "nonofficial-prefix"
    tail=c[len(API_ORIGIN):]
    if re.fullmatch(r"[A-Za-z0-9+._~/-]{1,256}",tail) is None or any(p in ("",".","..") for p in tail.split("/")):return "malformed-path"
    if re.fullmatch(r"(?:(?:~[a-z0-9][a-z0-9+.-]{0,63}/)?ubuntu/\+archive/[a-z0-9][a-z0-9+.-]{0,63})",tail) is None:return "strict-shape-mismatch"
    return "primary" if c==ARCHIVE else "other-official-reference-unproved"
def record_diagnostic(raw):
    stage="object";vector=();copy="unclassified"
    try:row=bounded_json(raw)
    except ValueError:stage="json-refused";row=None
    if stage=="object" and type(row) is not dict:stage="not-object"
    if stage=="object":
        fields=(("source_package_name","glibc"),("source_package_version","2.43-2ubuntu2.8"),("component_name","main"),("distro_series_link",SERIES),("archive_link",ARCHIVE),("self_link",ARCHIVE+"/+sourcepub/19024843"),("pocket","Security"),("status","Superseded"))
        vec=[classify_value(row,k,v) for k,v in fields]
        dates=(("date_created",SECURITY_ROW[3]),("date_published",SECURITY_ROW[4]),("date_removed",SECURITY_ROW[5]),("date_superseded",SECURITY_ROW[6]))
        vec.extend(classify_value(row,k,v,True) for k,v in dates)
        vec.append(classify_value(row,"package_signer_link",API_ORIGIN+"~mdeslaur"))
        vec.append(classify_value(row,"packageupload_link",None))
        copy=classify_copy(row)
        vec.append("match" if copy in ("primary","other-official-reference-unproved") else copy)
        vector=tuple(vec);need(len(vector)==15)
    # Independently execute the unchanged original strict record predicate.
    try:strict_copy=security_record(raw);strict=True
    except ValueError:strict=False;strict_copy=None
    all_match=stage=="object" and vector==("match",)*15
    need(not strict or (all_match and strict_copy==copy))
    if strict:outcome="current-strict-pass"
    elif all_match:outcome="unknown-strict-refusal"
    else:outcome="classified-refusal"
    return stage,vector,copy,strict,outcome
def diagnostic_controls():
    metadata_controls()
    def enc(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
    row={"source_package_name":"glibc","source_package_version":"2.43-2ubuntu2.8","component_name":"main","distro_series_link":SERIES,"archive_link":ARCHIVE,"self_link":ARCHIVE+"/+sourcepub/19024843","pocket":"Security","status":"Superseded","date_created":SECURITY_ROW[3],"date_published":SECURITY_ROW[4],"date_removed":SECURITY_ROW[5],"date_superseded":SECURITY_ROW[6],"package_signer_link":API_ORIGIN+"~mdeslaur","packageupload_link":None,"copied_from_archive_link":ARCHIVE}
    need(record_diagnostic(enc(row))==("object",("match",)*15,"primary",True,"current-strict-pass"))
    other=dict(row,copied_from_archive_link=API_ORIGIN+"~example/ubuntu/+archive/staged")
    need(record_diagnostic(enc(other))==("object",("match",)*15,"other-official-reference-unproved",True,"current-strict-pass"))
    for k,i in (("source_package_name",0),("source_package_version",1),("component_name",2),("distro_series_link",3),("archive_link",4),("self_link",5),("pocket",6),("status",7),("package_signer_link",12),("packageupload_link",13)):
        x=dict(row);x[k]="wrong";stage,vec,copy,strict,outcome=record_diagnostic(enc(x))
        need(stage=="object" and vec[i]=="wrong-value" and vec.count("match")==14 and not strict and outcome=="classified-refusal")
    for k,i in (("date_created",8),("date_published",9),("date_removed",10),("date_superseded",11)):
        x=dict(row);x[k]="not-a-date";stage,vec,copy,strict,outcome=record_diagnostic(enc(x))
        need(vec[i]=="wrong-format" and vec.count("match")==14 and not strict)
    for x,category in ((None,"null"),(123,"wrong-type"),("https://example.invalid/a","nonofficial-prefix"),(API_ORIGIN+"ubuntu/../x","malformed-path"),(API_ORIGIN+"~example/+archive/ubuntu/staged","strict-shape-mismatch")):
        q=record_diagnostic(enc(dict(row,copied_from_archive_link=x)))
        need(q[1][14]==category and q[1].count("match")==14 and q[2]==category and not q[3])
    for k,i in (("packageupload_link",13),("copied_from_archive_link",14),("date_published",9)):
        x=dict(row);del x[k];q=record_diagnostic(enc(x));need(q[1][i]=="missing" and not q[3])
    q=record_diagnostic(enc(dict(row,source_package_version=123)));need(q[1][1]=="wrong-type" and not q[3])
    q=record_diagnostic(enc(dict(row,status=None)));need(q[1][7]=="null" and not q[3])
    need(record_diagnostic(b'{"x":1,"x":2}')==("json-refused",(),"unclassified",False,"classified-refusal"))
    need(record_diagnostic(b"[]")==("not-object",(),"unclassified",False,"classified-refusal"))
def main():
    global DEADLINE,phase,signed,index_match
    need(OWNER_APPROVED and os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REF")==BRANCH)
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME","NETRC","NODE_AUTH_TOKEN","NPM_TOKEN","NPM_CONFIG_USERCONFIG","LD_PRELOAD","LD_LIBRARY_PATH","LD_AUDIT","OPENSSL_CONF","OPENSSL_MODULES") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
    DEADLINE=time.monotonic()+150
    need(METADATA_ONLY and BUILTIN_PROVIDER_APPROVED and NETWORK_APPROVED)
    phase="offline";key,rows,context_pin=offline()
    phase="metadata-controls";diagnostic_controls()
    context_recheck(context_pin,rows);need(provider_closed())
    raw=request(PUB_PATH,1048576)
    phase="post-request-custody";context_recheck(context_pin,rows);need(provider_closed() and not pending and requests==1)
    phase="publication-field-diagnostic";stage,vector,copy,strict,outcome=record_diagnostic(raw)
    context_recheck(context_pin,rows);need(provider_closed() and not pending and requests==1 and METADATA_ONLY);remaining()
    print("HUB_LAUNCHPAD_GLIBC_SECURITY_RECORD_DIAGNOSTIC_OK requests=1 closureKnown=true stage="+stage+" fields="+(",".join(vector) if vector else "unclassified")+" copyShape="+copy+" currentStrictPass="+str(strict).lower()+" outcome="+outcome+" priorFailureCauseEstablished=false publicMetadataOnly=true sourceFileRequest=false originAdmitted=false signerAuthority=false sourceProvenance=false release=false",flush=True)
try:main()
except BaseException as e:
    safe=phase if phase in ("authorization","offline","offline-provider-initial","offline-builtin-stock-custody","offline-builtin-map-parity","offline-builtin-gzip-provider-kat","offline-builtin-post-custody","offline-sha512","offline-sha256","offline-sha1","offline-xz-armor","offline-xz-packets","offline-xz-primary","offline-xz-signature-shape","offline-xz-math","offline-ubuntu-armor","offline-ubuntu-packets","offline-ubuntu-primary","offline-ubuntu-signature-shape","offline-ubuntu-math","offline-xz-negative","offline-rfc-canonical","offline-cleartext-controls","offline-gzip-controls","offline-index-controls","offline-tls-context","offline-tls-floor","offline-context-provider-parity","metadata-controls","request","dns","tls","framing","body","post-request-custody","publication-field-diagnostic") else "unknown"
    print("HUB_LAUNCHPAD_GLIBC_SECURITY_RECORD_DIAGNOSTIC_REFUSED phase="+safe+" requests="+str(requests)+" closureKnown="+str(not pending and provider_closed()).lower()+" publicMetadataOnly=true sourceFileRequest=false signatureAuthority=false sourceProvenance=false release=false",flush=True)
    raise SystemExit(1)
