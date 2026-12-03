import hashlib,json,os,pathlib,re,stat,sys
pid,mount,receipt=sys.argv[1:]
assert re.fullmatch(r'[1-9][0-9]{0,8}',pid)
proc=pathlib.Path('/proc')/pid
mount=pathlib.Path(mount)
assert mount.is_absolute() and mount.resolve(strict=True)==mount
expected=json.loads(pathlib.Path(receipt).read_text())
def identity():
    with (proc/'stat').open() as f: s=f.read(4096)
    assert s.startswith(pid+' (')
    return s.rsplit(') ',1)[1].split()[19]
def fields(st): return (os.major(st.st_dev),os.minor(st.st_dev),st.st_ino)
def check(path,digest,relevant=(),proc_exe=False):
    flags=os.O_RDONLY | os.O_CLOEXEC | os.O_NONBLOCK
    if not proc_exe: flags |= os.O_NOFOLLOW
    with os.fdopen(os.open(path,flags),'rb') as f:
        st=os.fstat(f.fileno()); assert stat.S_ISREG(st.st_mode) and 0<st.st_size<=512*1024*1024
        if relevant: assert fields(st) in relevant
        h=hashlib.sha256()
        for b in iter(lambda:f.read(1024*1024),b''): h.update(b)
        assert h.hexdigest()==digest
        post=os.fstat(f.fileno())
        assert (post.st_dev,post.st_ino,post.st_size,post.st_mtime_ns)==(st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns)
        return fields(st)
before=identity()
with (proc/'maps').open() as f: raw=f.read(2**20+1)
assert len(raw)<=2**20 and raw.endswith('\n')
def mappings(expected_path):
    hits=set()
    for line in raw.splitlines():
        parts=line.split(maxsplit=5)
        if len(parts)==6 and parts[5]==str(expected_path):
            a,b=parts[3].split(':')
            hits.add((int(a,16),int(b,16),int(parts[4])))
    assert len(hits)==1 and next(iter(hits))[2]>0, str(expected_path.name)+' not uniquely mapped'
    return hits
exe=mount/'diagnostic-hub'; assert (proc/'exe').resolve(strict=True)==exe
members=expected['members']
assert check(proc/'exe',members['diagnostic-hub']['sha256'],mappings(exe),True)==fields(exe.stat())
check(mount/'resources/app.asar',members['resources/app.asar']['sha256'])
lib=mount/'libffmpeg.so'; check(lib,members['libffmpeg.so']['sha256'],mappings(lib))
ld=pathlib.Path(expected['interpreter']).resolve(strict=True)
check(ld,expected['host_loader']['sha256'],mappings(ld))
assert identity()==before
print(json.dumps(dict(pidIdentityStable=True,executableMapped=True,asarMatched=True,ffmpegMapped=True,loaderMapped=True,processStartDigest=hashlib.sha256((pid+':'+before).encode()).hexdigest(),artifactSHA256=expected['artifact_sha256'],releaseAcceptance=False)))
