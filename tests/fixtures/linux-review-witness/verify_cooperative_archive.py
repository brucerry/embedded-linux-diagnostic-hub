"""Read back diagnostic guest cpio metadata and bytes without extracting or booting."""
import gzip
import hashlib
import re
import stat
from pathlib import Path
from cooperative_guest_files import FILES

CAP=1200*1024*1024
LIMIT=65536
def verify_image(path, expected, handoff):
    if set(expected)!=set(FILES):raise ValueError('wrong fixture scope')
    remaining=CAP
    names=set()
    projected=set()
    with gzip.open(path,'rb') as source:
        def take(n):
            nonlocal remaining
            if n>remaining:raise ValueError('archive bound')
            data=source.read(n)
            if len(data)!=n:raise ValueError('truncated archive')
            remaining-=n
            return data
        for _ in range(4096):
            header=take(110)
            if not re.fullmatch(rb'070701[0-9a-fA-F]{104}',header):raise ValueError('invalid newc record')
            fields=[int(header[i:i+8],16) for i in range(6,110,8)]
            _,mode,uid,gid,links,_,size,_,_,_,_,n,_=fields
            if not 1<=n<=321 or size>CAP:raise ValueError('invalid archive member bounds')
            text=take(n)
            if text[-1]!=0 or b'\0' in text[:-1]:raise ValueError('invalid member name')
            name=text[:-1].decode('ascii')
            if any(take((-(110+n))%4)):raise ValueError('invalid name padding')
            if name=='TRAILER!!!':
                if size!=0 or mode!=0:raise ValueError('invalid archive trailer')
                break
            if name in names:raise ValueError('duplicate archive member')
            names.add(name)
            fixture=name.removeprefix('fixture/')
            if name.startswith('fixture/') and fixture in expected:
                if (mode,uid,gid,links)!=(stat.S_IFREG|0o644,0,0,1) or not 0<size<=4*1024*1024:
                    raise ValueError('unsafe guest fixture metadata')
                if hashlib.sha256(take(size)).hexdigest()!=expected[fixture]:
                    raise ValueError('guest fixture bytes changed')
                projected.add(fixture)
            else:
                pending=size
                while pending:
                    count=min(pending,LIMIT);take(count);pending-=count
            if any(take((-size)%4)):raise ValueError('invalid data padding')
        else:
            raise ValueError('archive member count exceeded')
        if projected!=set(expected):raise ValueError('guest fixture projection incomplete')
        with Path(handoff).open('rb') as original:
            for block in iter(lambda:original.read(LIMIT),b''):
                if not take(len(block))==block:raise ValueError('installer handoff differs')
        if source.read(1):raise ValueError('unexpected trailing archive record')
    return len(projected)

if __name__=='__main__':
    import argparse
    cli=argparse.ArgumentParser()
    for name in ('image','manifest','handoff'):
        cli.add_argument(name,type=Path)
    args=cli.parse_args()
    raw=args.manifest.read_bytes()
    if hashlib.sha256(raw).hexdigest()!='a0cc0b43a8a967fe9d7bb378eed7759f0d44efc7798ce6372018ffc29d23199c':
        raise ValueError('wrong archive fixture manifest')
    expected={n:h for h,n in map(str.split,raw.decode('ascii').splitlines())}
    print('COOPERATIVE_PROFILE_FILES_VERIFIED',verify_image(args.image,expected,args.handoff))
