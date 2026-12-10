"""Prepare, but do not start, an isolated cooperative-quit guest."""
import os,stat
from pathlib import Path
from project_guest_input import rows_from_project
from stream_guest_source import snapshot
DESCRIPTOR='diagnostic-hub-setup-payload.json'

def read_record(dirfd,name,cap):
    fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,dir_fd=dirfd)
    with os.fdopen(fd,'rb') as f:
        s=os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or not 0<s.st_size<=cap:
            raise ValueError('guest record type or size')
        raw=f.read(s.st_size+1)
        if len(raw)!=s.st_size or not snapshot(os.fstat(f.fileno()))==snapshot(s)==snapshot(os.stat(name,dir_fd=dirfd,follow_symlinks=False)):
            raise ValueError('guest record changed')
        return raw

def prepare(fixture,source,runtime,archive,receipt,output,pack):
    if source.resolve(strict=True)!=source or fixture.resolve(strict=True)!=fixture:
        raise ValueError('guest input directories must be exact')
    flags=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC
    src=os.open(source,flags)
    try:
        ctl=os.open(fixture,flags)
        try:
            plan,modes=rows_from_project(read_record(ctl,'installed-projection.json',1048576),
                                         read_record(src,DESCRIPTOR,4*1024*1024))
            return pack(runtime,archive,receipt,source/DESCRIPTOR,output,source_inputs=(src,plan,modes))
        finally:os.close(ctl)
    finally:os.close(src)

if __name__=='__main__':
    import argparse
    from functools import partial
    from guest_pack_cooperative import pack
    a=argparse.ArgumentParser()
    for k in ('fixture','source','runtime','archive','receipt','output'):a.add_argument('--'+k,type=Path,required=True)
    x=a.parse_args()
    prepare(x.fixture,x.source,x.runtime,x.archive,x.receipt,x.output,partial(pack,cooperative=True))
