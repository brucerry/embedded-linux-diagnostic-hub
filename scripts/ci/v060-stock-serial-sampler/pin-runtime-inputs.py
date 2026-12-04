"""Pin independent archive-member and host-loader bytes before starting AppImage."""
import hashlib,json,os,pathlib,re,stat,subprocess,sys
image,expected,receipt=sys.argv[1:]
assert re.fullmatch('[a-f0-9]{64}',expected)
image=pathlib.Path(image)
assert image.is_absolute() and image.resolve(strict=True)==image
def digest(f, limit):
    h=hashlib.sha256()
    n=0
    for b in iter(lambda:f.read(1<<20),b''):
        n+=len(b); assert n<=limit
        h.update(b)
    assert n>0
    return dict(sha256=h.hexdigest(),bytes=n)
def file(path,limit):
    fd=os.open(path,os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW)
    with os.fdopen(fd,'rb') as f:
        assert stat.S_ISREG(os.fstat(f.fileno()).st_mode)
        return digest(f,limit)
assert file(image,200<<20)['sha256']==expected
members={}
for name in ('diagnostic-hub','resources/app.asar','libffmpeg.so'):
    pinned=file(image.parent/'readback'/name,300<<20)
    with subprocess.Popen(['unsquashfs','-o','870904','-cat',str(image),name],stdout=subprocess.PIPE) as p:
        assert digest(p.stdout,300<<20)==pinned and p.wait(timeout=10)==0
    members[name]=pinned
elf=subprocess.check_output(['readelf','-l',str(image.parent/'readback'/'diagnostic-hub')],text=True,timeout=3)
interp='/lib64/ld-linux-x86-64.so.2'
assert f'[Requesting program interpreter: {interp}]' in elf
loader=pathlib.Path(interp).resolve(strict=True)
assert file(image,200<<20)['sha256']==expected
with pathlib.Path(receipt).open('x') as f:
    json.dump(dict(artifact_sha256=expected,members=members,interpreter=interp,host_loader=file(loader,10<<20)),f)
