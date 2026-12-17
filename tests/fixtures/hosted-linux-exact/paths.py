import hashlib,os,re,resource,stat,struct,subprocess,sys,tempfile
def ledger(raw):
    if not 0<len(raw)<=131072: raise ValueError("listing-size")
    out=[]
    for row in raw.splitlines():
        m=re.fullmatch(rb"([dl-][rwxstST-]{9}) +([0-9]+/[0-9]+) +([0-9]+(?:, *[0-9]+)?) +(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) +(squashfs-root(?:/[^\x00-\x1f]*)?)",row)
        if not m: raise ValueError("unexpected-listing")
        out.append(m.groups())
    if not 1<=len(out)<=256: raise ValueError("entry-count")
    raw_paths=[row[4].split(b" -> ",1)[0].removeprefix(b"squashfs-root/") for row in out if row[4]!=b"squashfs-root"]
    if len(raw_paths)!=len(set(raw_paths)):
        raise ValueError("duplicate-path")
    return set(raw_paths)

def unpacked_paths():
    root=os.open(".",os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        for part in ("product","release","linux-unpacked"):
            sub=os.open(part,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=root)
            os.close(root)
            root=sub
        paths=set()
        def visit(fd,prefix,depth):
            if depth>12: raise ValueError("depth")
            for name in os.listdir(fd):
                label=os.fsencode(name)
                if not label or any(c<32 for c in label): raise ValueError("path")
                key=prefix+label
                if len(paths)>=256 or key in paths: raise ValueError("count")
                paths.add(key)
                item=os.stat(name,dir_fd=fd,follow_symlinks=False)
                if stat.S_ISDIR(item.st_mode):
                    child=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
                    try: visit(child,key+b"/",depth+1)
                    finally: os.close(child)
                elif not (stat.S_ISREG(item.st_mode) or stat.S_ISLNK(item.st_mode)):
                    raise ValueError("type")
        visit(root,b"",0)
        return paths
    finally: os.close(root)
def metadata():
    root=os.open(".",os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        for part in ("product","release"):
            sub=os.open(part,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=root)
            os.close(root)
            root=sub
        fd=os.open("Diagnostic-Hub-linux-x64.AppImage",os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=root)
    finally: os.close(root)
    try:
        s=os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or not 944728<s.st_size<256*1024*1024: raise ValueError("file")
        h=os.pread(fd,64,0)
        if h[:6]!=b"\x7fELF\x02\x01" or h[8:11]!=b"AI\x02": raise ValueError("runtime")
        off=struct.unpack_from("<Q",h,40)[0]
        ent,count=struct.unpack_from("<HH",h,58)
        if ent!=64 or off+ent*count!=944632: raise ValueError("offset")
        sb=os.pread(fd,96,944632)
        if len(sb)!=96 or sb[:4]!=b"hsqs" or struct.unpack_from("<HH",sb,28)!=(4,0): raise ValueError("superblock")
        inodes,epoch,bs,frags=struct.unpack_from("<4I",sb,4)
        comp,_,flags,nids=struct.unpack_from("<4H",sb,20)
        size=struct.unpack_from("<Q",sb,40)[0]
        if not 1<=inodes<=256 or not 96<=size<=s.st_size-944632: raise ValueError("bounds")
        with tempfile.TemporaryFile() as log:
            def cap():
                resource.setrlimit(resource.RLIMIT_FSIZE,(131072,131072))
            p=subprocess.run(["/usr/bin/unsquashfs","-processors","1","-lln","-o","944632",f"/proc/self/fd/{fd}"],pass_fds=(fd,),env={"LC_ALL":"C","TZ":"UTC","PATH":"/usr/bin:/bin"},stdin=subprocess.DEVNULL,stderr=subprocess.DEVNULL,stdout=log,timeout=8,preexec_fn=cap)
            after=os.fstat(fd)
            identity=lambda x:(x.st_dev,x.st_ino,x.st_size,x.st_mode,x.st_nlink,x.st_mtime_ns,x.st_ctime_ns)
            if p.returncode or identity(after)!=identity(s): raise ValueError("listing")
            log.seek(0)
            result=ledger(log.read(131073))
        return (inodes,epoch,bs,frags,comp,flags,nids,size),result
    finally: os.close(fd)


def diff(paths,reference):
    if len(reference)!=81 or any(not re.fullmatch(r'[a-f0-9]{64}',h) for h in reference):
        raise ValueError("reference")
    matched={hashlib.sha256(p).hexdigest():p for p in paths}
    if len(matched)!=len(paths):
        raise ValueError("collision")
    extra=[matched[h] for h in sorted(matched.keys()-reference)]
    missing=len(reference-matched.keys())
    approved={
        b'libEGL.so':'libEGL', b'libGLESv2.so':'libGLESv2',
        b'chrome-management-service':'chrome-management-service',
        b'libvulkan.so':'libvulkan-alias',
        b'resources/default_app.asar':'default-app-asar',
        b'.DS_Store':'Finder-metadata',
    }
    return missing, [(hashlib.sha256(p).hexdigest(), approved.get(p, 'resources' if p.startswith(b'resources/') else 'locale' if p.startswith(b'locales/') else 'other')) for p in extra]

if __name__=='__main__':
    try:
        block,packed=metadata()
        unpacked=unpacked_paths()
        adds=packed-unpacked
        ref=os.path.join(os.path.dirname(__file__),"reference.sha256")
        with open(ref, "rt", encoding="ascii") as fh:
            raw=fh.read(5300)
        if len(raw)!=5265: raise ValueError("reference-size")
        missing,extra=diff(unpacked,set(raw.splitlines()))
        safe=",".join(f"{name}:{hash_value}" for hash_value,name in extra) if len(extra)<=3 else "more-than-three"
        print(f"::notice title=AppImage unpacked reference delta::missing={missing} extra={len(extra)} candidates={safe or 'none'}",flush=True)
        expected=(b"usr",b".DirIcon",b"diagnostic-hub.png",b"diagnostic-hub.desktop")
        count=[sum(p.split(b"/",1)[0]==g for p in adds) for g in expected]
        other=len(adds)-sum(count)
        payload_ref="b684862adc8603d23d2203514b683cc6fe19ab512b39cf06f6f7fe4768a98a32"
        added_ref="2a3a66771124d50028577da34013877d8ed6f74343dcb5553ad324c0e1224678"
        def match(paths, digest):
            return "match" if hashlib.sha256(b"\n".join(sorted(paths))).hexdigest()==digest else "diff"
        print(f"::notice title=AppImage path classification::packed={len(packed)} unpacked={len(unpacked)} missing={len(unpacked-packed)} added={len(adds)} known-groups={','.join(map(str,count))} other={other} unpacked-ref={match(unpacked,payload_ref)} payload-ref={match(packed&unpacked,payload_ref)} wrapper-ref={match(adds,added_ref)}")
    except (OSError,ValueError,struct.error,subprocess.SubprocessError):
        print("::notice title=AppImage path classification::unavailable-or-unadmitted",flush=True)
        raise SystemExit(1)
