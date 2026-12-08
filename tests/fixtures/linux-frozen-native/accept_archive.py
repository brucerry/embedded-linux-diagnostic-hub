import hashlib,json,stat,sys
from pathlib import Path
ARCHIVE='cc77f61dccf5c035d48d8e22ea2a07dfede8a02943db480ba5bc5019897517dd'
TAR='d9e7eac3ce61355d03e81c234dd2396ec450b9c7f61ca85ed7263c528c777276'
SIZE=125178786
def admit(p):
    meta=p.lstat()
    if not stat.S_ISREG(meta.st_mode) or meta.st_size!=SIZE or meta.st_nlink!=1:
        raise ValueError('archive is not the exact regular single-link size')
    with p.open('rb') as fd: h=hashlib.file_digest(fd,'sha256').hexdigest()
    if h!=ARCHIVE: raise ValueError('archive digest differs')
    return {'result':'byte_exact','sha256':h,'bytes':meta.st_size,'install_verified':False}
if __name__=='__main__':
    try: print(json.dumps(admit(Path(sys.argv[1])),sort_keys=True))
    except (OSError,ValueError,IndexError) as e:
        print('REFUSED:',e,file=sys.stderr);sys.exit(78)
