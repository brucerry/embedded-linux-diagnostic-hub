"""Verify a frozen app inventory before and after one test-only copy."""
from pathlib import Path, PurePosixPath
import hashlib, json, os, shutil, stat, sys

APP='resources/app.asar'

def identity(p):
    st=p.lstat()
    if not stat.S_ISREG(st.st_mode):
        raise ValueError('not a regular file')
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1<<20),b''): h.update(b)
    return dict(bytes=st.st_size,mode=stat.S_IMODE(st.st_mode),sha256=h.hexdigest(),type='file')

def inventory(root):
    if not root.is_absolute() or root.resolve(strict=True)!=root or not root.is_dir():
        raise ValueError('noncanonical app root')
    got={}
    for dp,dirs,files in os.walk(root,followlinks=False):
        for name in dirs:
            if not stat.S_ISDIR((Path(dp)/name).lstat().st_mode):
                raise ValueError('unexpected directory type')
        for name in files:
            p=Path(dp)/name
            got[p.relative_to(root).as_posix()]=identity(p)
    return got

def prepare(stock,control,projection,overlay,sha):
    expected=projection['files']
    for k in expected:
        p=PurePosixPath(k)
        if p.is_absolute() or '..' in p.parts or p.as_posix()!=k: raise ValueError('unsafe member')
    if 'diagnostic-hub' not in expected or APP not in expected:
        raise ValueError('required members missing')
    if not control.is_absolute() or control.parent.resolve(strict=True)!=control.parent or os.path.lexists(control):
        raise ValueError('control destination already exists or is not private and canonical')
    if stock==control or stock in control.parents:
        raise ValueError('nested or identical controls refused')
    src=identity(overlay)
    if src['sha256']!=sha or sha==expected[APP]['sha256']:
        raise ValueError('wrong control ASAR')
    if inventory(stock)!=expected:
        raise ValueError('stock inventory does not match')
    control.mkdir(mode=0o700)
    for name in expected:
        out=control/name
        out.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(overlay if name==APP else stock/name,out)
        out.chmod(expected[name]['mode'])
    replacement={**src,'mode':expected[APP]['mode']}
    if inventory(stock)!=expected or inventory(control)!=(expected|{APP:replacement}):
        raise ValueError('unexpected lane difference')
    return {'members':len(expected),'changed':[APP],'stock_asar':expected[APP]['sha256'],'minimal_asar':sha,'runtime_exe':expected['diagnostic-hub']['sha256']}

if __name__=='__main__':
    src,dst,manifest,overlay=map(Path,sys.argv[1:5])
    print(json.dumps(prepare(src,dst,json.loads(manifest.read_text()),overlay,sys.argv[5]),sort_keys=True))
