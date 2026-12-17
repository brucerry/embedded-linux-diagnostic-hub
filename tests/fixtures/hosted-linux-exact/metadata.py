import hashlib,os,re,resource,stat,struct,subprocess,sys,tempfile
def ledger(raw):
    if not 0<len(raw)<=131072: raise ValueError("listing-size")
    out=[]
    for row in raw.splitlines():
        m=re.fullmatch(rb"([dl-][rwxstST-]{9}) +([0-9]+/[0-9]+) +([0-9]+(?:, *[0-9]+)?) +(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) +(squashfs-root(?:/[^\x00-\x1f]*)?)",row)
        if not m: raise ValueError("unexpected-listing")
        out.append(m.groups())
    if not 1<=len(out)<=256: raise ValueError("entry-count")
    categories={
        "paths-and-links": [s[4] for s in out],
        "permissions-and-owners": [b" ".join((s[4],s[0],s[1])) for s in out],
        "regular-file-sizes": [b" ".join((s[4],s[2])) for s in out if s[0][:1]==b"-"],
        "minute-timestamps": [b" ".join((s[4],s[3])) for s in out],
    }
    return {k:hashlib.sha256(b"\n".join(sorted(v))).hexdigest() for k,v in categories.items()}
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

REF_BLOCK = (105,1797378946,131072,0,6,720,1,122257041)
REF_LEDGER = {
    'paths-and-links':'d3506db25d153731beacbbcb91b844530abfecfc4debe79a725a09badff09949',
    'permissions-and-owners':'562acfafeb465f11c5d4dcd104c1b1fa3ceb91dcac2df31bd519494856d61f5d',
    'regular-file-sizes':'3bfdfe375b9b0eea1ac027fe06922f4899935cb91d12a980c7c3176c4cce3d04',
    'minute-timestamps':'d7ac6c0e64c946c851a69accc382361eb5df4f7ca014241dd6926bb7bb36c044'
}
if __name__=='__main__':
    try:
        block,receipt=metadata()
        opts=lambda b:(b[2],b[3],b[4],b[5],b[6])
        for k,v in {'format-options':opts(block)==opts(REF_BLOCK),
                    'inode-count':block[0]==REF_BLOCK[0], 'creation-time':block[1]==REF_BLOCK[1],
                    **{k:receipt[k]==v for k,v in REF_LEDGER.items()}}.items():
            print(f'::notice title=SquashFS {k}::'+('matched' if v else 'differs'),flush=True)
    except (OSError,ValueError,struct.error,subprocess.SubprocessError):
        print('::notice title=SquashFS metadata::unavailable-or-unadmitted',flush=True)
        raise SystemExit(1)
