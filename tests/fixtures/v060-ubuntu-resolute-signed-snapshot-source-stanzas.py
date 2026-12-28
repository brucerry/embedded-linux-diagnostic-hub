#!/usr/bin/env python3
# Dormant fixed historical official Ubuntu source metadata verification; no archive fetch or loader.
import base64, datetime, hashlib, hmac, http.client, ipaddress, os, re, socket, ssl, stat, sys, time, zlib
OWNER_APPROVED=True
HOST="snapshot.ubuntu.com"
PREFIX="/ubuntu/20261214T000000Z/dists/resolute-security/"
RELEASE_PATH=PREFIX+"InRelease"
INDEX_PATH=PREFIX+"main/source/Sources.gz"
BRANCH="refs/heads/ci/v060-ubuntu-resolute-signed-snapshot-source-stanzas-20261228"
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
def need(ok):
    if not ok:raise Refused()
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
    need(not pending and ((requests==0 and target==RELEASE_PATH and exact is None) or (requests==1 and signed and target==INDEX_PATH and type(exact) is int)))
    phase="request";pending=True
    conn=OneAddressHTTPS(HOST,CONTEXT)
    r=None
    try:
        requests+=1
        conn.request("GET",target,headers={"Accept":"application/octet-stream","Accept-Encoding":"identity","User-Agent":"Hub-signed-source-metadata/1","Connection":"close"})
        r=conn.getresponse();phase="framing"
        headers=r.getheaders();need(len(headers)<=64)
        def values(k):return [v for n,v in headers if n.lower()==k]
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
    need(hashlib.sha256(armor).hexdigest()==expected_sha)
    raw=armor_rows(lines(armor,8192),b"PUBLIC KEY BLOCK")
    a=packet_rows(raw,8192)
    need([x[0] for x in a]==([6,13,2,14,2] if kat else [6,13,2]))
    if not kat:need(len(raw)==1167 and hashlib.sha256(raw).hexdigest()=="5ebbeeb474034b1fa7e50abbe6f136e177fc826219e01f314b3623f7b3097e96")
    n,e,created,prefix=primary(a[0][1],fpr);uid=a[1][1]
    need(uid==(b"Lasse Collin <lasse.collin@tukaani.org>" if kat else b"Ubuntu Archive Automatic Signing Key (2018) <ftpmaster@ubuntu.com>"))
    h,u,left,s,head=sig_parts(a[2][1],19)
    if not kat:
        need(set(h)=={2,27,11,21,22,30,23} and h[2]==be(1537196506,4) and h[27]==b"\x03" and set(u)=={16} and u[16]==fpr[-8:] and created==1537196506)
    data=prefix+b"\xb4"+be(len(uid),4)+uid
    d=sig_digest(data,head);math_verify(n,e,s,d,left)
    if kat:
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
def provider_metadata():
    need(sys.executable=="/usr/bin/python3.14" and sys.version_info[:2]==(3,14) and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1)
    rows=[]
    # Current standard hosted implementation metadata, not signed vendor provenance.
    for name in ("_hashlib","_ssl","zlib"):
        m=sys.modules.get(name);need(m is not None)
        path=getattr(m,"__file__",None)
        need(type(path) is str and re.fullmatch(r"/usr/lib/python3\.14/lib-dynload/"+re.escape(name)+r"\.cpython-314-x86_64-linux-gnu\.so",path) is not None)
        for p in ("/","/usr","/usr/lib","/usr/lib/python3.14","/usr/lib/python3.14/lib-dynload",path):
            s=os.lstat(p);need(s.st_uid==0 and not s.st_mode&0o022 and (stat.S_ISREG(s.st_mode) if p==path else stat.S_ISDIR(s.st_mode)))
        s=os.stat(path,follow_symlinks=False);rows.append((name,path,s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns))
    return tuple(rows)
def offline():
    global CONTEXT
    rows=provider_metadata()
    need(hashlib.sha512(b"abc").hexdigest()=="ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f")
    need(hashlib.sha256(b"abc").hexdigest()=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    need(hashlib.sha1(b"abc").hexdigest()=="a9993e364706816aba3e25717850c26c9cd0d89d")
    selfcert(KAT_ARMOR,"7b44485541eefe7cecb8bcf30682904bb6c3d70aae21bbfffc5fca742cb6f56f",bytes.fromhex("3690c240ce51b4670d30ad1c38ee757d69184620"),True)
    key=selfcert(KEY_ARMOR,"2a3cc57ab6b47626b496a101c29af6dfe54d54d03d613f2326b9f2a30a15c39b",FPR,False)
    # RFC9580 Appendix A.6 canonical transcript only; v6/Ed25519 never accepted by actual parser.
    v6rows=[b"What we need from the grocery store:",b"",b"- - tofu",b"- - vegetables",b"- - noodles",b""]
    salt=bytes.fromhex("76495f50218890f7f5e2ee3c1822514f70500f551d86e5c921e404e34a53fbac")
    tail=bytes.fromhex("06011b0a0000002905826398a363222106cb186c4f0609a697e4d52dfa6c722b0c1f1e27c18a56708f6525ec27bad9acc906ff00000031")
    need(hashlib.sha512(salt+canonical_rows(v6rows)+tail).hexdigest()=="69365bf44a97af1f0844f1f6ab83fdf6b36f26692efaa621a8aac91c4e29ea07e894cabc6e2f20eedfce6c03b89141a2cc7cbe245e6e7a5654addbec5000b89b")
    # Synthetic complete narrow v4 armor/framing controls.
    fake=b"-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA512\n\nA \t\n- -B\n\n-----BEGIN PGP SIGNATURE-----\n\nYWJj\n="+base64.b64encode(crc24(b"abc"))+b"\n-----END PGP SIGNATURE-----\n"
    expected=(b"A\r\n-B\r\n",b"abc")
    need(cleartext(fake)==expected and cleartext(fake.replace(b"\n",b"\r\n"))==expected)
    reject(lambda:cleartext(fake.replace(b"- -B",b"-B")))
    reject(lambda:cleartext(fake.replace(b"A \t",b"A\r")))
    reject(lambda:cleartext(fake+b"x\n"))
    gz=bytes.fromhex("1f8b08000000000000034b4c4a0600c241243503000000")
    need(unzip(gz,3)==b"abc")
    reject(lambda:unzip(gz+gz,6));reject(lambda:unzip(gz[:-1],3));reject(lambda:unzip(gz,2))
    offline_index_controls()
    # One private context; only strengthen an explicitly known lower/unset floor.
    CONTEXT=ssl.create_default_context()
    need(CONTEXT.check_hostname and CONTEXT.verify_mode==ssl.CERT_REQUIRED)
    old=CONTEXT.minimum_version;before=context_tuple(CONTEXT)
    if old in (ssl.TLSVersion.MINIMUM_SUPPORTED,ssl.TLSVersion.SSLv3,ssl.TLSVersion.TLSv1,ssl.TLSVersion.TLSv1_1):
        need(CONTEXT.maximum_version in (ssl.TLSVersion.MAXIMUM_SUPPORTED,ssl.TLSVersion.TLSv1_2,ssl.TLSVersion.TLSv1_3))
        CONTEXT.minimum_version=ssl.TLSVersion.TLSv1_2
        expected=ssl.TLSVersion.TLSv1_2
    else:
        need(old in (ssl.TLSVersion.TLSv1_2,ssl.TLSVersion.TLSv1_3));expected=old
    need(CONTEXT.minimum_version==expected and context_tuple(CONTEXT)==before and provider_metadata()==rows)
    return key,rows,(expected,before)
def context_tuple(c):
    return (c.maximum_version,c.options,c.verify_flags,c.security_level,c.protocol,c.verify_mode,c.check_hostname)
def context_recheck(expected,rows):
    need((CONTEXT.minimum_version,context_tuple(CONTEXT))==expected and CONTEXT.check_hostname and CONTEXT.verify_mode==ssl.CERT_REQUIRED and provider_metadata()==rows)
def main():
    global DEADLINE,phase,signed,index_match
    need(OWNER_APPROVED and os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REF")==BRANCH)
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME","NETRC","NODE_AUTH_TOKEN","NPM_TOKEN","NPM_CONFIG_USERCONFIG","LD_PRELOAD","LD_LIBRARY_PATH","LD_AUDIT","OPENSSL_CONF","OPENSSL_MODULES") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
    DEADLINE=time.monotonic()+150
    phase="offline";key,rows,context_pin=offline()
    context_recheck(context_pin,rows)
    raw=request(RELEASE_PATH,1048576)
    phase="release-signature";canonical,when=verify_release(raw,key)
    phase="historical-scope";entry,plain,date,until=release_info(canonical,when);signed=True
    context_recheck(context_pin,rows)
    data=request(INDEX_PATH,16*1048576,entry[0]);phase="index-integrity"
    need(len(data)==entry[0] and hashlib.sha256(data).hexdigest()==entry[1]);index_match=True
    phase="gzip";decoded=unzip(data,128*1048576)
    if plain is not None:need(len(decoded)==plain[0] and hashlib.sha256(decoded).hexdigest()==plain[1])
    phase="stanzas";out=stanzas(decoded);context_recheck(context_pin,rows);need(not pending and requests==2);remaining()
    print("HUB_UBUNTU_SIGNED_SNAPSHOT_OK snapshot=20261214T000000Z signedFingerprint="+FPR.hex()+" signatureTime="+str(when)+" date="+str(date)+" validUntil="+str(until)+" releaseSHA256="+hashlib.sha256(raw).hexdigest()+" indexBytes="+str(len(data))+" indexSHA256="+entry[1]+" stanzas=2 framedEntityEOF=true closureKnown=true signedSourceMetadata=true stockRuntimeKAT=true gzipIndexDecoded=true sourceArchive=false sourceArchiveDecoder=false loader=false vendorBinaryTrust=false independentRevocationClosure=false release=false",flush=True)
    for pkg,(v,files) in sorted(out.items()):
        for name,(n,digest) in files:
            print("HUB_UBUNTU_SIGNED_SOURCE_OBJECT package="+pkg.decode()+" version="+v.decode()+" file="+name.decode()+" bytes="+str(n)+" sha256="+digest,flush=True)
try:main()
except BaseException as e:
    safe=phase if phase in ("authorization","offline","request","dns","tls","framing","body","release-signature","historical-scope","index-integrity","gzip","stanzas") else "unknown"
    print("HUB_UBUNTU_SIGNED_SNAPSHOT_REFUSED phase="+safe+" requests="+str(requests)+" closureKnown="+str(not pending).lower()+" signedHistoricalRelease="+str(signed).lower()+" indexHashMatch="+str(index_match).lower()+" sourceArchive=false sourceArchiveDecoder=false loader=false vendorBinaryTrust=false independentRevocationClosure=false release=false",flush=True)
    raise SystemExit(1)
