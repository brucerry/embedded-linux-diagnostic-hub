#!/usr/bin/env python3
# Dormant public immutable X.Org source archive observation only.
# Never execute or install archive contents; no files or artifacts written.
import hashlib, http.client, ipaddress, json, os, re, socket, ssl, sys, time, zlib

OWNER_APPROVED=True
HOST="deb.debian.org"
PATH="/debian/pool/main/x/xorg-server/xorg-server_21.1.26.orig.tar.gz"
N=9062387
SHA="023f05307350a3645084353c81bfb62fe9b9afe2b5e885cabc0892ae87de1f31"
SHA512="7dccba40e96af51f46544e2c878ad6fa5a87dfc4c614648846fe41debbdec7565f2ecf2a676a9a02efc4f7d55578eab37890264d3f8c8e4e350001a0f5ad2860"
PREFIX="xorg-server-21.1.26/"
MEMBERS=("xkb/ddxLoad.c","include/xkb-config.h.in","meson_options.txt","meson.build","configure.ac","os/utils.c")
DEADLINE=None
phase="authorization"
def need(ok):
    if not ok:raise ValueError()
def remaining():
    x=DEADLINE-time.monotonic()
    need(x>0)
    return min(x,20.0)
class OneAddressHTTPS(http.client.HTTPSConnection):
    def connect(self):
        global phase
        phase="dns"
        need(not any(k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
        rows=socket.getaddrinfo(HOST,443,family=socket.AF_INET,type=socket.SOCK_STREAM,proto=socket.IPPROTO_TCP)
        need(1<=len(rows)<=16)
        addresses=[]
        for family,typ,proto,canon,addr in rows:
            need(family==socket.AF_INET and typ==socket.SOCK_STREAM and proto==socket.IPPROTO_TCP and addr[1]==443)
            ip=ipaddress.ip_address(addr[0]);need(ip.version==4 and ip.is_global and not ip.is_multicast)
            addresses.append(str(ip))
        chosen=sorted(set(addresses))[0]
        phase="tls"
        raw=socket.socket(socket.AF_INET,socket.SOCK_STREAM,socket.IPPROTO_TCP)
        try:
            raw.settimeout(remaining());raw.connect((chosen,443))
            need(raw.getpeername()==(chosen,443))
            self.sock=self._context.wrap_socket(raw,server_hostname=HOST)
            need(self.sock.getpeername()==(chosen,443))
        except BaseException:
            raw.close();raise
def octal(field):
    need(re.fullmatch(rb" *[0-7]+[\x00 ]*",field) is not None)
    return int(field.strip(b" \x00"),8)
def cstr(field):
    pos=field.find(b"\x00")
    if pos<0:return field
    need(not any(field[pos:]))
    return field[:pos]
def tar_fixed(blob):
    # Raw bounded USTAR (or exact plain GNU header with no extensions).
    # Reject PAX, GNU aliases/longnames, sparse, special objects and all links.
    need(len(blob)%512==0)
    seen=set();found={};count=0;pos=0
    while pos+512<=len(blob):
        remaining()
        h=blob[pos:pos+512];pos+=512
        if h==bytes(512):
            need(pos+512<=len(blob) and not any(blob[pos:]))
            need(set(found)=={PREFIX+x for x in MEMBERS})
            return count,found
        count+=1;need(count<=10000)
        need(octal(h[148:156])==sum(h[:148])+8*32+sum(h[156:]))
        mode,uid,gid,size,mtime=(octal(h[a:b]) for a,b in ((100,108),(108,116),(116,124),(124,136),(136,148)))
        need(mode<=0o7777 and uid<=0xffffffff and gid<=0xffffffff and size<=80*1024*1024 and mtime>=0)
        kind=h[156:157];need(kind in (b"0",b"\x00",b"5") and not any(h[157:257]))
        name=cstr(h[:100])
        if h[257:265]==b"ustar\x0000":
            prefix=cstr(h[345:500]);need(not any(h[500:512]))
            if prefix:name=prefix+b"/"+name
        else:
            need(h[257:265]==b"ustar  \x00" and not any(h[345:512]))
        for fld in (h[265:297],h[297:329]):need(all(32<=v<=126 for v in cstr(fld)))
        for fld in (h[329:337],h[337:345]):need(not any(fld) or octal(fld)==0)
        need(name and len(name)<=255 and all(32<=v<=126 for v in name))
        if kind==b"5":
            need(size==0)
            if name.endswith(b"/"):name=name[:-1]
        path=name.decode("ascii")
        need(path==PREFIX[:-1] or path.startswith(PREFIX))
        need(all(p not in ("",".","..") for p in path.split("/")) and path not in seen)
        seen.add(path)
        padded=(size+511)//512*512
        need(pos+padded<=len(blob) and not any(blob[pos+size:pos+padded]))
        if path in {PREFIX+x for x in MEMBERS}:
            need(kind in (b"0",b"\x00") and 0<size<=1024*1024)
            found[path]=blob[pos:pos+size]
        pos+=padded
    raise ValueError()
def main():
    global phase,DEADLINE
    need(OWNER_APPROVED and sys.flags.isolated==1 and sys.flags.dont_write_bytecode==1 and sys.flags.no_site==1)
    need(os.environ.get("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub" and os.environ.get("GITHUB_ACTOR")=="brucerry" and os.environ.get("RUNNER_ENVIRONMENT")=="github-hosted" and os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("RUNNER_ARCH")=="X64" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1")
    need(not any(k.upper() in ("SSL_CERT_FILE","SSL_CERT_DIR","SSLKEYLOGFILE","REQUESTS_CA_BUNDLE","CURL_CA_BUNDLE","PYTHONPATH","PYTHONHOME") or k.lower()=="proxy" or k.lower().endswith("_proxy") for k in os.environ))
    DEADLINE=time.monotonic()+110
    context=ssl.create_default_context()
    need(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED)
    # Ordinary hosted runner TLS only; independently published exact content
    # digests gate archive bytes, no claim of independently authenticated CA.
    phase="download"
    conn=OneAddressHTTPS(HOST,443,timeout=remaining(),context=context)
    r=None
    try:
        conn.request("GET",PATH,headers={"Accept-Encoding":"identity","User-Agent":"Hub-source-review/1"})
        r=conn.getresponse();phase="http"
        headers=r.getheaders()
        need(len(headers)<=64)
        def values(name):return [v for k,v in headers if k.lower()==name]
        need(r.status==200 and values("content-length")==[str(N)] and values("content-encoding") in ([],["identity"]) and not values("transfer-encoding") and not values("location"))
        raw=bytearray()
        while len(raw)<N:
            conn.sock.settimeout(remaining()) if conn.sock is not None else remaining()
            b=r.read(min(65536,N-len(raw)));need(b);raw.extend(b)
        need(r.read(1)==b"" and r.isclosed())
    finally:
        if r is not None:r.close()
        conn.close()
    need(r is not None and r.isclosed() and conn.sock is None)
    phase="digest"
    need(len(raw)==N and hashlib.sha256(raw).hexdigest()==SHA and hashlib.sha512(raw).hexdigest()==SHA512)
    phase="gzip"
    dec=zlib.decompressobj(wbits=31)
    body=dec.decompress(raw,80*1024*1024+1)
    need(len(body)<=80*1024*1024 and dec.eof and not dec.unused_data and not dec.unconsumed_tail)
    phase="tar";count,found=tar_fixed(body)
    phase="evidence"
    outputs=[]
    for role in MEMBERS:
        b=found[PREFIX+role];lines=b.decode("utf-8","strict").splitlines()
        need(len(lines)<=30000)
        # Exact upstream source text only from bounded fixed relevant regions,
        # never arbitrary archive paths or binary/process output.
        if role=="xkb/ddxLoad.c":
            idx=set(range(31,min(210,len(lines))))
        elif role=="os/utils.c":
            hits=[i for i,line in enumerate(lines) if any(x in line for x in ("Popen(", "System(", "execl(", '"/bin/sh"', "SIGCHLD"))]
            idx={j for i in hits for j in range(max(0,i-2),min(len(lines),i+3))}
        else:
            needles=("xkb_output_dir","xkb-output","xkb_bin_dir","xkb-bin-dir","xkb_dir","xkb-path","xkbcomp","xkm_output_dir","xkb_base_directory","xkb_config_root")
            hits=[i for i,line in enumerate(lines) if any(x in line.lower() for x in needles)]
            idx={j for i in hits for j in range(max(0,i-1),min(len(lines),i+2))}
        need(len(idx)<=200)
        selected=[]
        for i in sorted(idx):
            l=lines[i]
            need(len(l)<=1000 and all(c=="\t" or 32<=ord(c)<=126 for c in l))
            selected.append([i+1,l])
        outputs.append({"role":role,"bytes":len(b),"sha256":hashlib.sha256(b).hexdigest(),"selected":selected})
    encoded=json.dumps(outputs,ensure_ascii=True,separators=(",",":"))
    need(len(encoded)<=64000 and time.monotonic()<DEADLINE)
    print("HUB_XORG_PUBLIC_SOURCE_EVIDENCE "+encoded,flush=True)
    print("HUB_XORG_PUBLIC_SOURCE_OK bytes="+str(N)+" sha256="+SHA+" roles="+str(len(outputs))+" upstreamOnly=true distroBuildFlagsProved=false executed=false artifactUploaded=false releaseAcceptance=false",flush=True)
try:
    main()
except BaseException as e:
    safe_phase=phase if phase in ("authorization","download","dns","tls","http","digest","gzip","tar","evidence") else "unknown"
    category=("dns" if type(e) is socket.gaierror else "tls" if isinstance(e,ssl.SSLError) else
              "timeout" if isinstance(e,TimeoutError) else "transport" if isinstance(e,(OSError,http.client.HTTPException)) else
              "grammar" if isinstance(e,(ValueError,zlib.error,UnicodeError)) else "unexpected")
    print("HUB_XORG_PUBLIC_SOURCE_REFUSED phase="+safe_phase+" category="+category,flush=True)
    raise SystemExit(1)
