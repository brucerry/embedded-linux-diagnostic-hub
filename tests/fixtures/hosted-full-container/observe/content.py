import hashlib,os,re,stat,subprocess
def feed(fd,rel,actual,budget,stamps,depth=0):
    if depth>12: raise ValueError("depth")
    for name in os.listdir(fd):
        p=rel+b"/"+os.fsencode(name)
        if any(c<32 for c in p) or len(p)>512 or len(actual)>=128: raise ValueError("path")
        a=os.stat(name,dir_fd=fd,follow_symlinks=False)
        stamps.add(a.st_mtime_ns//10**9)
        if stat.S_ISDIR(a.st_mode):
            child=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
            try: feed(child,p,actual,budget,stamps,depth+1)
            finally: os.close(child)
        elif stat.S_ISREG(a.st_mode):
            budget[0]+=a.st_size
            if budget[0]>384*1024*1024 or a.st_nlink!=1: raise ValueError("budget")
            leaf=os.open(name,os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW,dir_fd=fd)
            with os.fdopen(leaf,'rb') as f:
                identity=lambda x:(x.st_dev,x.st_ino,x.st_size,x.st_mode,x.st_nlink,x.st_mtime_ns,x.st_ctime_ns)
                if identity(os.fstat(f.fileno()))!=identity(a): raise ValueError("changed")
                d=hashlib.sha256()
                left=a.st_size
                while left:
                    b=f.read(min(left,1024*1024))
                    if not b: raise ValueError("short")
                    d.update(b);left-=len(b)
                if f.read(1) or identity(os.fstat(f.fileno()))!=identity(a): raise ValueError("changed")
                actual[p]=d.hexdigest().encode()
        elif not stat.S_ISLNK(a.st_mode): raise ValueError("type")
def compare():
    with open(os.path.join(os.path.dirname(__file__),'content-reference.sha256'),'rb') as f:
        raw=f.read(16385)
    if not 0<len(raw)<=16384 or hashlib.sha256(raw).hexdigest()!='d54e056c3d4d1f48d04dfd1bc1d5df6d8ef7d72a90408f0278f992010f83d71c': raise ValueError("reference")
    lines=raw.splitlines()
    if not all(re.fullmatch(rb'[0-9a-f]{64}  \./[^\x00-\x1f]+',l) for l in lines): raise ValueError('reference')
    expected={k:v for v,k in (l.split(b'  ',1) for l in lines)}
    if len(lines)!=79 or len(expected)!=79: raise ValueError('reference')
    fd=os.open('.',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        for part in ('product','release','linux-unpacked'):
            sub=os.open(part,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
            os.close(fd);fd=sub
        real={}; budget=[0]; stamps={os.fstat(fd).st_mtime_ns//10**9}
        feed(fd,b'.',real,budget,stamps)
    finally: os.close(fd)
    common=expected.keys()&real.keys()
    bad=[p for p in common if expected[p]!=real[p]]
    known={b"./resources/"+p.encode():p for p in ("app.asar","diagnostic_hub_rename_noreplace.node","linux-installed-AppRun","linux-setup-bootstrap.cjs","linux-setup-install.cjs","linux-setup-install.sh","linux-setup-review.cjs","linux-setup-review.json")}
    candidates=','.join(sorted(known.get(p,'other') for p in bad)) if len(bad)<=8 else 'many'
    try:
        compiler=subprocess.check_output(['/usr/bin/cc','-dumpfullversion'],timeout=3,stderr=subprocess.DEVNULL,text=True).strip()
        if not re.fullmatch(r'[0-9]{1,3}(?:\.[0-9]{1,3}){1,3}',compiler): compiler='unrecognized'
    except (OSError,subprocess.SubprocessError):
        compiler='unavailable'
    print(f'::notice title=Unpacked resource identity::changed={candidates or "none"} gcc={compiler}',flush=True)
    groups=sorted({ 'resources' if p.startswith(b'./resources/') else 'runtime' for p in bad })
    relative=sorted({t-min(stamps) for t in stamps})
    print(f'::notice title=Unpacked file bytes::matched={len(common)-len(bad)} different={len(bad)} missing={len(expected.keys()-real.keys())} extra={len(real.keys()-expected.keys())} changed-groups={",".join(groups) or "none"} timestamp-seconds-buckets={len(stamps)} timestamps-absolute={"match" if stamps=={1797378937,1797378938,1797378940} else "diff"} timestamps-relative={"match" if relative==[0,1,3] else "diff"}',flush=True)
if __name__=='__main__':
    try: compare()
    except (OSError,ValueError):
        print('::notice title=Unpacked file bytes::unavailable-or-unadmitted',flush=True)
        raise SystemExit(1)
