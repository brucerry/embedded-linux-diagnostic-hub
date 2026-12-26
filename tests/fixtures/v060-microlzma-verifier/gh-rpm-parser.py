# Exact gh 2.108.0 official RPM data-only parser. No network, filesystem,
# subprocess, command line, extraction write, trust or execution authority.
import hashlib, re, struct, stat, zlib, xml.etree.ElementTree as ET
SHA="bad80687c1da7ef3b72c1e5e1dfec110c2aa45bef43c68f888465ee7c191ac80"
KEY_SHA="6084d5d7bd8e288441e0e94fc6275570895da18e6751f70f057485dc2d1a811b"
PRIMARY_SIGNER="7F38BBB59D064DBCB3D84D725612B36462313325"
FILENAME="gh_2.108.0_linux_amd64.rpm"
REPO="{http://linux.duke.edu/metadata/repo}"
PKG="{http://linux.duke.edu/metadata/common}"
MAX_META=4*1024*1024
MAX_XML=32*1024*1024
MAX_RPM=32*1024*1024
MAX_CPIO=128*1024*1024
MAX_BIN=80*1024*1024
# Exact signed RPM already authenticated in one approved data intake.
RPM_BYTES=15902225
CONTENT_BYTES=42170145
CPIO_BYTES=42207628
class Refused(Exception): pass
def need(ok,code):
    if not ok: raise Refused(code)
def digest(b): return hashlib.sha256(b).hexdigest()
def num(s,limit,code):
    need(type(s) is str and re.fullmatch(r"0|[1-9][0-9]{0,18}",s)!=None,code)
    n=int(s); need(0<=n<=limit,code); return n
def xml(raw,cap):
    need(type(raw) is bytes and 0<len(raw)<=cap and b"<!" not in raw and b"\0" not in raw,"xml")
    text=raw.decode("utf-8","strict")
    need(text.count("<?")<=1 and ("<?" not in text or text.startswith("<?xml ")),"xml")
    root=ET.fromstring(text)
    return root
def one(parent,tag):
    found=parent.findall(tag)
    need(len(found)==1,"xml-field")
    return found[0]
def simple(parent,tag):
    elem=one(parent,tag)
    need(len(elem)==0 and not elem.attrib and elem.text is not None,"xml-scalar")
    return elem.text
def hash_field(parent,tag,extra=None):
    elem=one(parent,tag)
    attrs={"type":"sha256"}
    if extra is not None: attrs.update(extra)
    need(elem.attrib==attrs and len(elem)==0 and elem.text is not None and
         re.fullmatch(r"[a-f0-9]{64}",elem.text)!=None,"xml-hash")
    return elem.text
def gunzip(raw,cap):
    need(type(raw) is bytes and 0<len(raw)<=MAX_RPM and raw[:3]==b"\x1f\x8b\x08","gzip")
    d=zlib.decompressobj(16+zlib.MAX_WBITS)
    result=d.decompress(raw,cap+1)
    need(len(result)<=cap and d.eof and not d.unused_data and not d.unconsumed_tail,"gzip-end")
    return result
def primary_record(repomd,now):
    # Caller must independently verify detached signature of these exact
    # immutable bytes, expected key/primary and trusted time before this call.
    need(type(now) is int and 0<now<2**63,"time")
    root=xml(repomd,262144)
    need(root.tag==REPO+"repomd","repomd")
    rows=[x for x in root.findall(REPO+"data") if x.get("type")=="primary"]
    need(len(rows)==1 and rows[0].attrib=={"type":"primary"},"primary-row")
    d=rows[0]
    sha=hash_field(d,REPO+"checksum")
    open_sha=hash_field(d,REPO+"open-checksum")
    size=num(simple(d,REPO+"size"),MAX_META,"primary-size")
    open_size=num(simple(d,REPO+"open-size"),MAX_XML,"primary-open-size")
    stamp=num(simple(d,REPO+"timestamp"),2**63-1,"primary-time")
    need(size>0 and open_size>0 and 0<=now-stamp<=45*86400,"primary-time")
    loc=one(d,REPO+"location")
    path="repodata/"+sha+"-primary.xml.gz"
    need(loc.attrib=={"href":path} and len(loc)==0 and not loc.text,"primary-path")
    return (path,sha,size,open_sha,open_size)
def package_record(repomd,compressed,now):
    _,sha,size,open_sha,open_size=primary_record(repomd,now)
    need(type(compressed) is bytes and len(compressed)==size and digest(compressed)==sha,"primary-digest")
    raw=gunzip(compressed,MAX_XML)
    need(len(raw)==open_size and digest(raw)==open_sha,"primary-open-digest")
    root=xml(raw,MAX_XML)
    need(root.tag==PKG+"metadata" and set(root.attrib)=={"packages"},"catalog")
    rows=list(root)
    need(len(rows)==num(root.attrib["packages"],10000,"catalog-count") and all(x.tag==PKG+"package" for x in rows),"catalog-count")
    selected=[]
    for p in rows:
        name=simple(p,PKG+"name")
        arch=simple(p,PKG+"arch")
        v=one(p,PKG+"version")
        need(set(v.attrib)=={"epoch","ver","rel"} and len(v)==0 and not v.text,"version")
        if name=="gh" and arch=="x86_64" and v.attrib["ver"]=="2.108.0":
            selected.append(p)
    need(len(selected)==1,"package-unique")
    p=selected[0]
    need(p.attrib=={"type":"rpm"} and one(p,PKG+"version").attrib=={"epoch":"0","ver":"2.108.0","rel":"1"},"package-version")
    sha=hash_field(p,PKG+"checksum",{"pkgid":"YES"})
    need(sha==SHA,"package-publisher-pin")
    loc=one(p,PKG+"location")
    need(loc.attrib=={"href":FILENAME} and len(loc)==0 and not loc.text,"package-path")
    sz=one(p,PKG+"size")
    need(set(sz.attrib)=={"package","installed","archive"} and len(sz)==0 and not sz.text,"package-size")
    size=num(sz.get("package"),MAX_RPM,"package-size")
    archive=num(sz.get("archive"),MAX_CPIO,"package-archive")
    installed=num(sz.get("installed"),MAX_CPIO,"package-installed")
    need(size==RPM_BYTES and archive==installed==CONTENT_BYTES,"package-size")
    return size,archive
def header(raw,pos):
    need(pos>=96 and pos+16<=len(raw) and raw[pos:pos+8]==b"\x8e\xad\xe8\x01\0\0\0\0","rpm-header")
    count,size=struct.unpack_from(">II",raw,pos+8)
    need(1<=count<=8192 and 0<size<=8*1024*1024,"rpm-header-bound")
    start=pos+16+16*count
    end=start+size
    need(end<=len(raw),"rpm-header-extent")
    store=memoryview(raw)[start:end]
    tags={}
    for i in range(count):
        tag,kind,offset,n=struct.unpack_from(">IIII",raw,pos+16+16*i)
        need(tag not in tags and offset<=size and n<=size,"rpm-index")
        if kind in (1,2,3,4,5,7):
            width={1:1,2:1,3:2,4:4,5:8,7:1}[kind]
            need(offset+n*width<=size,"rpm-value-bound")
        elif kind in (6,8,9):
            need(n==1 if kind==6 else n<=8192,"rpm-string-count")
            need(offset<size and n>0,"rpm-string-bound")
            at=offset
            # Bound searches to header store only; no payload scanning.
            for _ in range(n):
                stop=raw.find(b"\0",start+at,end)
                need(stop!=-1,"rpm-string-end")
                at=stop-start+1
        else: raise Refused("rpm-kind")
        tags[tag]=(kind,offset,n)
    return tags,store,end
def string_tag(tags,store,tag,expected):
    need(tag in tags,"rpm-tag")
    kind,off,n=tags[tag]
    need(kind==6 and n==1,"rpm-tag")
    expected=expected.encode("ascii")+b"\0"
    need(bytes(store[off:off+len(expected)])==expected,"rpm-tag-value")
def uint_tag(tags,store,tag,expected):
    need(tag in tags,"rpm-tag")
    kind,off,n=tags[tag]
    need(kind==4 and n==1 and struct.unpack_from(">I",store,off)[0]==expected,"rpm-tag-value")
def pad(raw,pos):
    end=(pos+3)&~3
    need(end<=len(raw) and raw[pos:end]==b"\0"*(end-pos),"cpio-padding")
    return end
def archive_binary(raw):
    at=0; rows={}; chosen=None; regular_bytes=0; other_bytes=0; overhead=0
    need(type(raw) is bytes and len(raw)==CPIO_BYTES,"cpio-exact-size")
    while True:
        need(at+110<=len(raw) and len(rows)<=4096,"cpio-header")
        entry_start=at
        h=raw[at:at+110]
        need(h[:6] in (b"070701",b"070702") and re.fullmatch(rb"[0-9A-Fa-f]{104}",h[6:])!=None,"cpio-header")
        f=[int(h[6+i*8:14+i*8],16) for i in range(13)]
        _,mode,uid,gid,nlink,_,size,_,_,_,_,namesize,check=f
        start=at+110
        need(1<namesize<=512 and start+namesize<=len(raw),"cpio-name")
        name=raw[start:start+namesize]
        need(name[-1:]==b"\0" and b"\0" not in name[:-1],"cpio-name")
        name=name[:-1]
        pos=pad(raw,start+namesize)
        need(pos+size<=len(raw),"cpio-size")
        data=memoryview(raw)[pos:pos+size]
        at=pad(raw,pos+size)
        overhead+=at-entry_start-size
        need((h[:6]==b"070701" and check==0) or (h[:6]==b"070702" and sum(data)&0xffffffff==check),"cpio-check")
        if name==b"TRAILER!!!":
            need(size==0 and len(raw)-at<512 and not any(raw[at:]),"cpio-end")
            overhead+=len(raw)-at
            break
        # Exact authenticated RPM uses absolute destination names. These
        # bytes are selectors only; never materialize a member pathname.
        need(name.startswith(b"/usr/") and not name.startswith(b"//"),"cpio-path")
        name=name[1:]
        need((name==b"usr/bin/gh" or name.startswith(b"usr/share/")) and re.fullmatch(rb"[A-Za-z0-9_./+@=-]+",name)!=None and
             all(x not in (b"",b".",b"..") for x in name.split(b"/")) and name not in rows,"cpio-path")
        kind=stat.S_IFMT(mode)
        need(kind==stat.S_IFREG and nlink==1,"cpio-kind")
        if kind==stat.S_IFDIR: need(size==0,"cpio-dir")
        if kind==stat.S_IFREG:
            need(nlink==1,"cpio-regular-link")
            regular_bytes+=size
        else: other_bytes+=size
        need(regular_bytes<=CONTENT_BYTES and other_bytes<=CONTENT_BYTES,"cpio-data-bound")
        rows[name]=kind
        if name==b"usr/bin/gh":
            need(chosen is None and kind==stat.S_IFREG and nlink==1 and uid==gid==0 and
                 mode&0o7777==0o755 and 0<size<=MAX_BIN,"gh-member")
            chosen=bytes(data)
    need(len(rows)==247 and chosen is not None and all(rows.get(p,stat.S_IFDIR)==stat.S_IFDIR for p in (b"usr",b"usr/bin")),"gh-member")
    need(other_bytes==0 and regular_bytes==CONTENT_BYTES and overhead==CPIO_BYTES-CONTENT_BYTES and
         regular_bytes+other_bytes+overhead==len(raw),"cpio-content-accounting")
    return chosen
def elf_static(binary):
    need(len(binary)>=64 and binary[:7]==b"\x7fELF\x02\x01\x01","gh-elf")
    et,em,ev=struct.unpack_from("<HHI",binary,16)
    phoff=struct.unpack_from("<Q",binary,32)[0]
    ehsize,phsize,n=struct.unpack_from("<HHH",binary,52)
    need(et in (2,3) and em==62 and ev==1 and ehsize==64 and phsize==56 and 1<=n<=128 and
         phoff>=64 and phoff+n*56<=len(binary),"gh-elf")
    loads=0;execs=0
    for i in range(n):
        kind,flags,off,va,pa,filesz,memsz,align=struct.unpack_from("<IIQQQQQQ",binary,phoff+56*i)
        need(off<=len(binary) and filesz<=len(binary)-off and kind not in (2,3),"gh-static")
        if kind==1:
            need(filesz<=memsz and not (flags&1 and flags&2),"gh-load")
            loads+=1;execs+=bool(flags&1)
    need(loads>=1 and execs>=1,"gh-static")
def extract(repomd,compressed,rpm,now):
    size,archive=package_record(repomd,compressed,now)
    need(type(rpm) is bytes and len(rpm)==size and digest(rpm)==SHA,"rpm-digest")
    need(len(rpm)>=96 and rpm[:8]==b"\xed\xab\xee\xdb\x03\x00\x00\x00","rpm-lead")
    sig_tags,sig_store,sigend=header(rpm,96)
    uint_tag(sig_tags,sig_store,1007,CONTENT_BYTES)
    start=(sigend+7)&~7
    need(start<=len(rpm) and not any(rpm[sigend:start]),"rpm-sig-padding")
    tags,store,payload=header(rpm,start)
    for tag,value in ((1000,"gh"),(1001,"2.108.0"),(1002,"1"),(1022,"x86_64"),(1124,"cpio"),(1125,"gzip")):
        string_tag(tags,store,tag,value)
    if 1003 in tags: uint_tag(tags,store,1003,0)
    # This exact nFPM package reports sum of content bytes as archive size.
    # Do not generalize that quirk to other RPMs; exact full package SHA is pinned.
    uint_tag(tags,store,1009,CONTENT_BYTES)
    need(1046 not in tags and archive==CONTENT_BYTES,"rpm-archive-tag")
    data=gunzip(rpm[payload:],MAX_CPIO)
    need(len(data)==CPIO_BYTES and struct.unpack_from("<I",rpm,len(rpm)-4)[0]==CPIO_BYTES,"rpm-archive-size")
    gh=archive_binary(data)
    elf_static(gh)
    return gh
