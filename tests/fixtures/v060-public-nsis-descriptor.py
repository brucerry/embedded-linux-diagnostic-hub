#!/usr/bin/env python3
# Dormant one public NSIS release asset encoded-header descriptor-only observation.
# No decoder import, member enumeration, extraction, source execution, or artifact write.
import base64, hashlib, hmac, http.client, ipaddress, os, re, socket, ssl, sys, time, zlib

OWNER_APPROVED=True
HOST="api.github.com"
PATH="/repos/electron-userland/electron-builder-binaries/releases/assets/16428442"
ASSET_HOST="release-assets.githubusercontent.com"
ASSET_PREFIX="/github-production-release-asset/65527128/"
BRANCH="refs/heads/ci/v060-public-nsis-descriptor-20261228"
SIZE=1287512
SHA512_B64="VKMiizYdmNdJOWpRGz4trl4lD++BvYP2irAXpMilheUP0pc93iKlWAoP843Vlraj8YG19CVn0j+dCo/hURz9+Q=="
SHA512_HEX="54a3228b361d98d749396a511b3e2dae5e250fef81bd83f68ab017a4c8a585e50fd2973dde22a5580a0ff38dd596b6a3f181b5f42567d23f9d0a8fe1511cfdf9"
HISTORICAL_ARGUMENT="9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa"
DEADLINE=None
phase="authorization"
pending=False
requests=0
publisher_match=False
argument_match=False

class Refused(ValueError):
    def __init__(self,code):self.code=code

def need(ok,code="grammar"):
    if not ok:raise Refused(code)

def remaining():
    x=DEADLINE-time.monotonic()
    need(x>0)
    return min(x,20.0)

def redirect_target(location):
    need(type(location) is str and 1<=len(location)<=8192)
    prefix="https://"+ASSET_HOST+ASSET_PREFIX
    need(location.startswith(prefix))
    suffix=location[len(prefix):]
    m=re.fullmatch(r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\?([A-Za-z0-9._~%&=+:/-]{1,8000})",suffix)
    need(m is not None)
    query=m.group(2)
    need(re.search(r"%(?![0-9A-Fa-f]{2})",query) is None)
    # Return exact origin-form bytes as originally received, never decode or log.
    return ASSET_PREFIX+suffix

def public_ipv4(value):
    ip=ipaddress.ip_address(value)
    return ip.version==4 and ip.is_global and not (ip.is_private or ip.is_reserved or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified)

class OneAddressHTTPS(http.client.HTTPSConnection):
    def __init__(self,host,context):
        need(host in (HOST,ASSET_HOST))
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

def request(host,target,context,first):
    global phase,pending,requests
    need(not pending and requests==(0 if first else 1))
    need((first and host==HOST and target==PATH) or (not first and host==ASSET_HOST and target.startswith(ASSET_PREFIX)))
    phase="request"
    pending=True
    conn=OneAddressHTTPS(host,context)
    r=None
    try:
        requests+=1
        conn.request("GET",target,headers={"Accept":"application/octet-stream","Accept-Encoding":"identity","User-Agent":"Hub-public-asset-review/1","Connection":"close"})
        r=conn.getresponse()
        phase="framing"
        headers=r.getheaders()
        need(len(headers)<=64)
        def values(name):return [v for k,v in headers if k.lower()==name]
        need(values("content-encoding") in ([],["identity"]) and not values("transfer-encoding") and not values("www-authenticate") and not values("proxy-authenticate"))
        cl=values("content-length")
        if r.status==302:
            phase="redirect"
            need(first and cl==["0"] and r.length==0 and len(values("location"))==1)
            target2=redirect_target(values("location")[0])
            need(r.read(1)==b"" and r.length==0)
            result=(target2,None)
        else:
            need(r.status==200 and cl==[str(SIZE)] and r.length==SIZE and not values("location") and values("content-type")==["application/octet-stream"])
            phase="body"
            raw=bytearray()
            while len(raw)<SIZE:
                need(conn.tls_owner is not None)
                conn.tls_owner.settimeout(remaining())
                b=r.read1(min(65536,SIZE-len(raw)))
                need(0<len(b)<=SIZE-len(raw))
                raw.extend(b)
            need(r.length==0 and r.read(1)==b"")
            result=(None,raw)
    finally:
        try:
            if r is not None:r.close()
        finally:
            conn.retire()
        need(r is None or r.isclosed())
        pending=False
    remaining()
    return result

def envelope(raw):
    n=len(raw)
    need(33<=n<=2*1048576)
    need(raw[:8]==b"7z\xbc\xaf\x27\x1c\x00\x04")
    def le(a,b):return int.from_bytes(raw[a:b],"little")
    need(zlib.crc32(raw[12:32])==le(8,12))
    off,size=le(12,20),le(20,28)
    need(off<=n-32 and 1<=size<=262144)
    start=32+off
    need(size==n-start)
    need(zlib.crc32(memoryview(raw)[start:n])==le(28,32))
    kind=raw[start]
    need(kind in (1,23))
    return "plain" if kind==1 else "encoded"

def test_envelope(kind,offset=3,tail=b""):
    next_header=bytes((kind,0))
    fields=offset.to_bytes(8,"little")+len(next_header).to_bytes(8,"little")+zlib.crc32(next_header).to_bytes(4,"little")
    return bytearray(b"7z\xbc\xaf\x27\x1c\x00\x04"+zlib.crc32(fields).to_bytes(4,"little")+fields+b"abc"+next_header+tail)

def rejected(fn,arg):
    try:fn(arg)
    except ValueError:return
    raise ValueError()

def offline():
    expected=base64.b64decode(SHA512_B64,validate=True)
    need(len(expected)==64 and expected.hex()==SHA512_HEX and base64.b64encode(expected).decode("ascii")==SHA512_B64)
    need(re.fullmatch(r"[0-9a-f]{64}",HISTORICAL_ARGUMENT) is not None)
    need(hashlib.sha512(b"abc").hexdigest()=="ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f")
    need(hashlib.sha256(b"abc").hexdigest()=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    need(zlib.crc32(b"123456789")==0xcbf43926)
    need(envelope(test_envelope(1))=="plain" and envelope(test_envelope(23))=="encoded")
    for ordinal in (0,7,8,32+3):
        bad=test_envelope(1);bad[ordinal]^=1;rejected(envelope,bad)
    rejected(envelope,test_envelope(1,offset=(1<<64)-1))
    rejected(envelope,test_envelope(1,tail=b"x"))
    rejected(envelope,test_envelope(0))
    uid="01234567-0123-0123-0123-0123456789ab"
    url="https://"+ASSET_HOST+ASSET_PREFIX+uid+"?a=b%2F&c=d"
    need(redirect_target(url)==ASSET_PREFIX+uid+"?a=b%2F&c=d")
    for bad in (url.replace("https:","http:"),url.replace(ASSET_HOST,ASSET_HOST+".example"),url.replace(ASSET_HOST,ASSET_HOST+":443"),url.replace("65527128","65527129"),url.replace(uid,"../"+uid),url.replace(uid,uid+"%2f"),url+"#x",url+"%Q0",url+"\r",url.split("?")[0],url+"x"*8192):
        rejected(redirect_target,bad)
    for bad in ("127.0.0.1","169.254.2.3","224.0.0.1","192.168.1.1","240.0.0.1","100.64.0.1","0.0.0.0"):
        need(not public_ipv4(bad))
    return expected


# Bounded descriptor-only audit. No decoder import or native archive operation.
MAX_HEADER=1048576
DECODER_DICT_CAP=16*1048576
codec="unknown"
descriptor_complete=False

class HeaderCursor:
    def __init__(self,raw):self.raw=raw;self.at=0
    def take(self,n):
        remaining()
        need(type(n) is int and 0<n<=len(self.raw)-self.at,"desc-bounds")
        v=self.raw[self.at:self.at+n];self.at+=n;return v
    def byte(self):return self.take(1)[0]
    def expect(self,n):need(self.byte()==n,"desc-tag")
    def peek(self):
        need(self.at<len(self.raw),"desc-bounds")
        return self.raw[self.at]
    def uint(self):
        first=self.byte();mask=0x80;v=0
        for i in range(8):
            if not first&mask:
                v|=(first&(mask-1))<<(8*i)
                need(i==0 or v>=1<<(7*i),"desc-uint-canonical")
                return v
            v|=self.byte()<<(8*i);mask>>=1
        need(v>=1<<56,"desc-uint-canonical")
        return v
    def digest(self):
        self.expect(0x0a)
        # Strict one stream CRC defined for all, no alternative bitmap encoding.
        self.expect(1)
        return int.from_bytes(self.take(4),"little")

def lzma2_dictionary(prop):
    need(type(prop) is int and 0<=prop<=40,"desc-prop")
    return 0xffffffff if prop==40 else (2|(prop&1))<<(prop//2+11)

def lzma1_properties(prop):
    need(len(prop)==5 and prop[0]<225,"desc-lzma1-prop")
    a=prop[0];lc=a%9;v=a//9;pb=v//5;lp=v%5
    dictionary=max(4096,int.from_bytes(prop[1:5],"little"))
    return dictionary,lc,lp,pb

def descriptor(raw):
    global codec,descriptor_complete
    need(envelope(raw)=="encoded","desc-not-encoded")
    start=32+int.from_bytes(raw[12:20],"little")
    c=HeaderCursor(memoryview(raw)[start:])
    c.expect(0x17);c.expect(0x06)
    pos=c.uint();need(c.uint()==1,"desc-stream-count")
    c.expect(0x09);packed=c.uint()
    need(pos<=start-32 and 0<packed<=MAX_HEADER and packed==start-32-pos,"desc-packed-range")
    packed_at=32+pos
    packed_crc=None
    if c.peek()==0x0a:
        packed_crc=c.digest()
        need(zlib.crc32(memoryview(raw)[packed_at:start])==packed_crc,"desc-packed-crc")
    c.expect(0);c.expect(0x07);c.expect(0x0b)
    need(c.uint()==1,"desc-folder-count");c.expect(0)
    need(c.uint()==1,"desc-coder-count")
    flags=c.byte()
    need(flags&0xf0==0x20 and 1<=flags&0x0f<=8,"desc-coder-flags")
    method=bytes(c.take(flags&0x0f))
    codec="lzma2" if method==b"\x21" else "lzma1" if method==b"\x03\x01\x01" else "other"
    need(codec in ("lzma1","lzma2"),"desc-codec")
    if codec=="lzma2":
        need(c.uint()==1,"desc-property-size")
        dictionary=lzma2_dictionary(c.byte());lc=lp=pb=None
    else:
        need(c.uint()==5,"desc-property-size")
        dictionary,lc,lp,pb=lzma1_properties(c.take(5))
    c.expect(0x0c);unpacked=c.uint()
    need(1<=unpacked<=MAX_HEADER,"desc-unpacked-cap")
    # CRC metadata only. Optional declared unpack CRC does not prove decoded bytes.
    unpack_crc=c.digest() if c.peek()==0x0a else None
    c.expect(0);c.expect(0)
    need(c.at==len(c.raw),"desc-trailing")
    descriptor_complete=True
    return packed_at,packed,unpacked,packed_crc,unpack_crc,dictionary,lc,lp,pb

def synthetic_uint(n):
    need(0<=n<1<<14,"desc-fixture-uint")
    return bytes((n,)) if n<128 else bytes((0x80|(n>>8),n&255))

def synthetic_descriptor(method=b"\x21",props=b"\x14",pc=False,uc=True,tail=b""):
    pc_field=b"\x0a\x01"+zlib.crc32(b"xy").to_bytes(4,"little") if pc else b""
    uc_field=b"\x0a\x01"+zlib.crc32(b"zz").to_bytes(4,"little") if uc else b""
    inner=b"\x17\x06"+synthetic_uint(3)+b"\x01\x09\x02"+pc_field+b"\x00\x07\x0b\x01\x00\x01"+bytes((0x20|len(method),))+method+synthetic_uint(len(props))+props+b"\x0c\x02"+uc_field+b"\x00\x00"+tail
    fields=(5).to_bytes(8,"little")+len(inner).to_bytes(8,"little")+zlib.crc32(inner).to_bytes(4,"little")
    return bytearray(b"7z\xbc\xaf\x27\x1c\x00\x04"+zlib.crc32(fields).to_bytes(4,"little")+fields+b"abcxy"+inner)

def offline_descriptor():
    global codec,descriptor_complete
    need(lzma2_dictionary(0)==4096 and lzma2_dictionary(20)==4194304 and lzma2_dictionary(24)==16777216 and lzma2_dictionary(40)==0xffffffff,"desc-kat-dict")
    x=descriptor(synthetic_descriptor(pc=True))
    need(x==(35,2,2,zlib.crc32(b"xy"),zlib.crc32(b"zz"),4194304,None,None,None) and codec=="lzma2" and descriptor_complete,"desc-kat-lzma2")
    x=descriptor(synthetic_descriptor(method=b"\x03\x01\x01",props=b"\x5d\x00\x00\x40\x00",uc=False))
    need(x==(35,2,2,None,None,4194304,3,0,2) and codec=="lzma1" and descriptor_complete,"desc-kat-lzma1")
    corrupted=synthetic_descriptor(pc=True);corrupted[35]^=1
    for bad in (synthetic_descriptor(props=b"\x29"),synthetic_descriptor(method=b"\x03\x01\x01",props=b"\xe1\x00\x00\x40\x00"),synthetic_descriptor(method=b"\x99"),synthetic_descriptor(tail=b"x"),corrupted):
        codec="unknown";descriptor_complete=False
        try:descriptor(bad)
        except Refused:pass
        else:raise Refused("desc-kat-negative")
    codec="unknown";descriptor_complete=False

def crc_text(v):return "absent" if v is None else format(v,"08x")
def int_text(v):return "na" if v is None else str(v)


def main():
    global phase,DEADLINE,publisher_match,argument_match
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1)
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_REPOSITORY_ID")=="1405501450" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REF")==BRANCH)
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME","NETRC","NODE_AUTH_TOKEN","NPM_TOKEN","NPM_CONFIG_USERCONFIG") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
    DEADLINE=time.monotonic()+110
    phase="offline"
    expected=offline()
    offline_descriptor()
    context=ssl.create_default_context()
    need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED)
    target,raw=request(HOST,PATH,context,True)
    redirected=target is not None
    if redirected:
        need(raw is None and not pending)
        need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED)
        again,raw=request(ASSET_HOST,target,context,False)
        target=None
        need(again is None)
    need(raw is not None and len(raw)==SIZE and requests==(2 if redirected else 1) and not pending)
    phase="digest"
    publisher_match=hmac.compare_digest(hashlib.sha512(raw).digest(),expected)
    need(publisher_match)
    argument_match=hmac.compare_digest(hashlib.sha256(raw).hexdigest(),HISTORICAL_ARGUMENT)
    need(argument_match)
    phase="descriptor"
    packed_at,packed,n,pc,uc,dictionary,lc,lp,pb=descriptor(raw)
    packed_digest=hashlib.sha256(memoryview(raw)[packed_at:packed_at+packed]).hexdigest()
    remaining()
    print("HUB_PUBLIC_NSIS_HEADER_DESCRIPTOR_OK assetId=16428442 bytes="+str(SIZE)+" requests="+str(requests)+" redirect="+str(redirected).lower()+" publisherSHA512Match=true computedSHA256ArgumentMatch=true framedEntityEOF=true closureKnown=true envelopeCRC=true descriptorComplete=true codec="+codec+" packedOffset="+str(packed_at)+" packedBytes="+str(packed)+" packedSHA256="+packed_digest+" packedCRC="+crc_text(pc)+" unpackBytesDeclared="+str(n)+" unpackCRCDeclared="+crc_text(uc)+" dictionaryBytes="+str(dictionary)+" withinDecoderDictCap="+str(dictionary<=DECODER_DICT_CAP).lower()+" lc="+int_text(lc)+" lp="+int_text(lp)+" pb="+int_text(pb)+" headerDecoded=false memberRoster=false payloadDecode=false extracted=false sourceExecuted=false archiveDecoderImported=false providerAdmitted=false historicalEquivalence=false release=false",flush=True)

try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","offline","request","dns","tls","framing","redirect","body","digest","descriptor") else "unknown"
    category=(e.code if type(e) is Refused else "dns" if type(e) is socket.gaierror else "tls" if isinstance(e,ssl.SSLError) else "timeout" if isinstance(e,TimeoutError) else "transport" if isinstance(e,(OSError,http.client.HTTPException)) else "grammar" if isinstance(e,(ValueError,zlib.error,UnicodeError)) else "unexpected")
    print("HUB_PUBLIC_NSIS_HEADER_DESCRIPTOR_REFUSED phase="+safe_phase+" category="+category+" requests="+str(requests)+" closureKnown="+str(not pending).lower()+" publisherSHA512Match="+str(publisher_match).lower()+" computedSHA256ArgumentMatch="+str(argument_match).lower()+" codec="+codec+" descriptorComplete="+str(descriptor_complete).lower()+" headerDecoded=false memberRoster=false payloadDecode=false extracted=false sourceExecuted=false archiveDecoderImported=false providerAdmitted=false release=false",flush=True)
    raise SystemExit(1)
