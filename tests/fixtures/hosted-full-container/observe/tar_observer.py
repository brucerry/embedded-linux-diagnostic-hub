"""Bounded comparison of the stock Builder tar archive; never extracts files."""
import gzip
import hashlib
import json
import os
import stat
import struct
import sys
import tarfile
from pathlib import PurePosixPath

MAX_EXPANDED = 400 * 1024 * 1024
def require(ok):
    if not ok:
        raise ValueError('archive observation refused')
def digest_rows(rows):
    return hashlib.sha256((json.dumps(sorted(rows), separators=(',', ':'))+'\n').encode()).hexdigest()
class Bounded:
    def __init__(self, reader):
        self.reader = reader
        self.count = 0
    def read(self, size):
        require(isinstance(size, int) and 0 <= size <= MAX_EXPANDED - self.count)
        data = self.reader.read(size)
        self.count += len(data)
        return data
def observe(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as source:
        meta = os.fstat(source.fileno())
        require(stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1 and 18 <= meta.st_size <= 150*1024*1024)
        start = source.read(10)
        require(start[:3] == b'\x1f\x8b\x08')
        outer = start[3], struct.unpack_from('<I',start,4)[0], start[8], start[9]
        source.seek(-8, 2)
        trailer = struct.unpack('<II', source.read(8))
        require(0 < trailer[1] <= MAX_EXPANDED)
        source.seek(0)
        seen=set()
        rows=[]; payload=[]
        ordered=hashlib.sha256(); with_times=hashlib.sha256()
        total=0
        with gzip.GzipFile(fileobj=source) as unpacked, tarfile.open(fileobj=Bounded(unpacked),mode='r|') as archive:
            for item in archive:
                name=item.name
                key=PurePosixPath(name)
                require(len(seen)<256 and 0<len(name)<=400 and name not in seen and not key.is_absolute() and '..' not in key.parts)
                require((item.isdir() or item.isfile()) and isinstance(item.mtime,int) and 0<=item.size<=MAX_EXPANDED-total)
                seen.add(name)
                row=[name,item.type.decode(),item.size,item.mode,item.uid,item.gid,item.linkname]
                rows.append(row)
                ordered.update((name+'\n').encode())
                with_times.update(json.dumps(row+[item.mtime],separators=(',',':')).encode()+b'\n')
                if item.isfile():
                    total+=item.size
                    h=hashlib.sha256()
                    with archive.extractfile(item) as member:
                        for chunk in iter(lambda:member.read(1024*1024),b''):
                            h.update(chunk)
                    payload.append([name,h.hexdigest()])
        after=os.fstat(source.fileno())
        require(seen and (after.st_ino,after.st_size,after.st_mtime_ns,after.st_ctime_ns)==(meta.st_ino,meta.st_size,meta.st_mtime_ns,meta.st_ctime_ns))
    return {
        'gzip-header': outer==(8,1797378941,2,3),
        'gzip-trailer': trailer==(2412184197,342796800),
        'member-count': len(seen)==82,
        'member-order': ordered.hexdigest()=='e54d352ff29cedee8389d904f0171044710e4740508f496c3bac655d524ea48a',
        'member-metadata-with-times': with_times.hexdigest()=='13a6275eb55767ff938c1d96ee2e33ddfaf45e645634142daec00daf21ed6b53',
        'member-metadata-without-times': digest_rows(rows)=='733c6c0d159c2df63463b785da69ff4f0f53b43924d407c98aa2e065fc70ab82',
        'member-content': total==342732908 and digest_rows(payload)=='93675b14e0f01541b05548a853ff2a7befbab7af92694563556730ef691d2454',
    }
if __name__=='__main__':
    try:
        for field,ok in observe(sys.argv[1]).items():
            print('standard-tar '+field+'='+('matched' if ok else 'different'), flush=True)
    except (OSError,ValueError,IndexError,tarfile.TarError,EOFError):
        sys.exit('standard-tar observer unavailable')
