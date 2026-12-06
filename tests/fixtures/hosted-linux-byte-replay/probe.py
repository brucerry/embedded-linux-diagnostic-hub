import hashlib,json,os,selectors,stat,subprocess,sys,tempfile,time
from pathlib import Path
def digest(path):
    h=hashlib.sha256()
    n=0
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        assert stat.S_ISREG(os.fstat(f.fileno()).st_mode)
        for b in iter(lambda:f.read(1<<20),b''):
            n+=len(b)
            if n>200*1024*1024: raise ValueError('input exceeds bound')
            h.update(b)
    return h.hexdigest()
def exact_type(p):
    return subprocess.run(['/usr/bin/findmnt','--mountpoint',str(p),'-nro','FSTYPE'],text=True,capture_output=True,timeout=2).stdout.strip()
image=Path(sys.argv[1]).absolute()
image_hash,asar_hash=sys.argv[2:4]
assert os.getuid()!=0
assert digest(image)==image_hash,'AppImage digest mismatch'
helpers = [Path('/usr/bin')/name for name in ('fusermount3','fusermount')]
assert any(p.is_file() and p.stat().st_uid==0 and p.stat().st_mode & stat.S_ISUID for p in helpers), 'no packaged setuid-root FUSE helper'
assert stat.S_ISCHR(os.stat('/dev/fuse').st_mode), 'FUSE device missing'
with tempfile.TemporaryDirectory(prefix='fuse-capture-',dir=image.parent) as directory:
    root=Path(directory)
    env={'HOME':directory,'TMPDIR':directory,'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'}
    mount=None
    with open(image.parent/'mount-stderr.log','ab') as error:
        child=subprocess.Popen([image,'--appimage-mount'],env=env,cwd=root,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=error)
        try:
            with selectors.DefaultSelector() as sel:
                sel.register(child.stdout,selectors.EVENT_READ)
                assert sel.select(6),'mount output deadline'
                line=os.read(child.stdout.fileno(),4096).decode().strip()
            mount=Path(line)
            assert mount.parent==root and mount.name.startswith('.mount_')
            assert child.poll() is None
            typ=exact_type(mount)
            assert typ=='fuse' or typ.startswith('fuse.'),typ
            assert digest(mount/'resources/app.asar')==asar_hash
            assert (mount/'AppRun').is_file()
        finally:
            if child.poll() is None:
                child.terminate()
                try: child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    child.kill(); child.wait(timeout=2)
            for _ in range(50):
                if mount is None or not exact_type(mount): break
                time.sleep(.05)
            else: raise RuntimeError('mount still present')
    print(json.dumps({'imageSHA256':image_hash,'appAsarSHA256':asar_hash,'filesystem':typ,'mountReleased':True,'applicationLaunched':False,'releaseAcceptance':False}))
