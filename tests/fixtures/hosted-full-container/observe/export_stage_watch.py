"""Observe only an exclusive, empty test output directory (Linux, no process tracing)."""
import ctypes as C
import os
import re
import stat
import struct

NAME=re.compile(r'\.diagnostic-hub-export-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp')
CREATE, OPEN, CLOSE, DELETE, MOVED_FROM = 0x100,0x20,0x8,0x200,0x40
MASK=CREATE|OPEN|CLOSE|DELETE|MOVED_FROM|0x400|0x800
BAD=0x400|0x800|0x4000|0x8000

class Watch:
    def __init__(self,path):
        self.dir_fd=os.open(path,os.O_DIRECTORY|os.O_NOFOLLOW)
        self.fd=-1
        try:
            d=os.fstat(self.dir_fd)
            if d.st_uid!=os.getuid() or stat.S_IMODE(d.st_mode)!=0o700 or os.listdir(self.dir_fd):
                raise ValueError('expected empty owned private output directory')
            api=C.CDLL(None,use_errno=True)
            self.fd=api.inotify_init1(os.O_NONBLOCK|os.O_CLOEXEC)
            if self.fd<0: raise OSError(C.get_errno(),'inotify_init1')
            self.wd=api.inotify_add_watch(self.fd,os.fsencode('/proc/self/fd/'+str(self.dir_fd)),MASK)
            if self.wd<0: raise OSError(C.get_errno(),'inotify_add_watch')
        except BaseException:
            self.close()
            raise
    def close(self):
        for k in ('fd','dir_fd'):
            fd=getattr(self,k)
            if fd>=0:
                os.close(fd)
                setattr(self,k,-1)
    def __enter__(self): return self
    def __exit__(self,*_): self.close()
    def receipt(self):
        chunks=[]
        total=0
        while True:
            try: raw=os.read(self.fd,4096)
            except BlockingIOError: break
            if not raw: break
            total+=len(raw)
            if total>65536: raise ValueError('too many stage events')
            chunks.append(raw)
        rows=[]
        for raw in chunks:
            off=0
            while off<len(raw):
                wd,m,_,n=struct.unpack_from('iIII',raw,off);off+=16
                if off+n>len(raw) or m&BAD or wd!=self.wd:
                    raise ValueError('lost watch custody')
                name=os.fsdecode(raw[off:off+n].split(b'\0',1)[0]);off+=n
                if NAME.fullmatch(name):
                    rows.append((name,m))
        ids={name for name,_ in rows}
        if len(ids)!=1: raise ValueError('expected one exact native stage; observed=' + ('zero' if not ids else 'multiple'))
        stage=next(iter(ids))
        observed=[m for _,m in rows]
        if observed!=[CREATE,OPEN,CLOSE,DELETE]:
            raise ValueError('expected owner stage create / open / close-write / delete')
        if stage in os.listdir(self.dir_fd): raise ValueError('stage not retired')
        return {'stage':stage,'created':True,'opened':True,'closed':True,'removed':True}
