from pathlib import Path
import os,stat,hashlib,sys
EXPECTED={
'Diagnostic-Hub-linux-x64.AppImage':(123332184,'09f12f192315de93b99a63b23b25bea1240866644f1f5d6dedd5658cfd274732'),
'linux-unpacked/resources/app.asar':(45642383,'cd959117eccac2a5a792f78d971c7b34a9a6622c950a2728e1c431a0ad1a178b')}
def identity(a):
    return a.st_dev,a.st_ino,a.st_mode,a.st_nlink,a.st_size,a.st_mtime_ns,a.st_ctime_ns
def check(root,name,size,digest):
    parts=Path(name).parts
    f=os.open(root,os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
    for part in parts[:-1]:
        try: g=os.open(part,os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY,dir_fd=f)
        finally: os.close(f)
        f=g
    try: g=os.open(parts[-1],os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=f)
    finally: os.close(f)
    with os.fdopen(g,'rb') as h:
        a=os.fstat(h.fileno())
        if not stat.S_ISREG(a.st_mode) or a.st_nlink!=1 or a.st_size!=size:
            raise ValueError('unexpected-file')
        sha=hashlib.sha256()
        left=size
        while left:
            b=h.read(min(left,1024*1024))
            if not b: raise ValueError('truncated')
            sha.update(b);left-=len(b)
        if h.read(1) or identity(a)!=identity(os.fstat(h.fileno())) or sha.hexdigest()!=digest:
            raise ValueError('changed-or-different')
def report(root, expected):
    labels={
        'Diagnostic-Hub-linux-x64.AppImage':'AppImage',
        'linux-unpacked/resources/app.asar':'ASAR',
        'Diagnostic-Hub-linux-x64.tar.gz':'tar.gz',
    }
    failed=[]
    for name,(size,digest) in expected.items():
        try:
            check(root,name,size,digest)
            matched=True
        except (OSError,ValueError,IndexError):
            matched=False
            failed.append(name)
        print('::notice title=Standard build '+labels[name]+'::'+('matched' if matched else 'mismatch-or-unavailable'),flush=True)
    return failed
if __name__=='__main__':
    if len(sys.argv)!=2: sys.exit('Expected one release directory')
    root=sys.argv[1]
    failed=report(root,EXPECTED)
    report(root,{'Diagnostic-Hub-linux-x64.tar.gz':
        (125098367,'ea50ccc87710bd9e2ab08c8384cc8fb4c4153c7d4fdd37ea161d3369934d0d22')})
    if failed: sys.exit('Linux release artifacts did not match the exact candidate')
    print('Both admitted Linux artifacts matched; tar.gz receipt is diagnostic.')
