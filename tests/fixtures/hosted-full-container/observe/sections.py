import hashlib,json,os,stat,struct,sys,zlib
def open_candidate():
    d=os.open('.',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        for name in ('product','release'):
            f=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=d)
            os.close(d)
            d=f
        return os.open('Diagnostic-Hub-linux-x64.AppImage',os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)
    finally:
        os.close(d)
def tail_lengths(f, total, fs_end):
    if fs_end > total-4: raise ValueError('footer-bound')
    f.seek(total-4)
    footer=f.read(4)
    if len(footer)!=4: raise ValueError('short-read')
    n=struct.unpack('>I',footer)[0]
    gap=total-4-n-fs_end
    if not 0<n<1024*1024 or not 0<=gap<=4095: raise ValueError('footer-bound')
    f.seek(fs_end)
    pad=f.read(gap)
    if len(pad)!=gap or any(pad): raise ValueError('padding')
    compressed=f.read(n)
    if len(compressed)!=n: raise ValueError('short-read')
    reader=zlib.decompressobj(-zlib.MAX_WBITS)
    raw=reader.decompress(compressed,4*1024*1024)
    if not reader.eof or reader.unused_data or reader.unconsumed_tail: raise ValueError('blockmap-bound')
    if not isinstance(json.loads(raw).get('files'),list): raise ValueError('blockmap-shape')
    return gap,n

def inspect():
    fd=open_candidate()
    with os.fdopen(fd,'rb') as f:
        a=os.fstat(f.fileno())
        if not stat.S_ISREG(a.st_mode): raise ValueError('not-regular')
        if a.st_nlink!=1: raise ValueError('link-count')
        if not 256<a.st_size<256*1024*1024: raise ValueError('size-bound')
        print('::notice title=AppImage observed size::'+str(a.st_size),flush=True)
        h=f.read(64)
        if h[:6]!=b'\x7fELF\x02\x01' or h[8:11]!=b'AI\x02':
            raise ValueError('type')
        shoff=struct.unpack_from('<Q',h,40)[0]
        ent,n=struct.unpack_from('<HH',h,58)
        off=shoff+ent*n
        if ent!=64 or not n or not 64<=shoff<off<=min(a.st_size-96,4*1024*1024):
            raise ValueError('elf')
        f.seek(off)
        s=f.read(96)
        if s[:4]!=b'hsqs' or struct.unpack_from('<HH',s,28)!=(4,0):
            raise ValueError('fs')
        sz=struct.unpack_from('<Q',s,40)[0]
        if not 96<=sz<=a.st_size-off:
            raise ValueError('fs-length')
        gap,block=tail_lengths(f,a.st_size,off+sz)
        f.seek(0)
        results={}
        for label,left in [('runtime',off),('squashfs',sz),('padding',gap),('blockmap',block),('footer',4)]:
            count=left
            digest=hashlib.sha256()
            while left:
                part=f.read(min(left,1024*1024))
                if not part: raise ValueError('short-read')
                digest.update(part);left-=len(part)
            results[label]=(count,digest.hexdigest())
        b=os.fstat(f.fileno())
        if (a.st_dev,a.st_ino,a.st_size,a.st_mode,a.st_nlink,a.st_mtime_ns,a.st_ctime_ns)!=(b.st_dev,b.st_ino,b.st_size,b.st_mode,b.st_nlink,b.st_mtime_ns,b.st_ctime_ns) or f.read(1): raise ValueError('changed')
        return results

EXPECTED = {
    'runtime':(944632,'2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d'),
    'squashfs':(122257041,'0cec2da63b36d9716e658c71842181f032478251a95d17934e2eca4aa9f6d179'),
    'padding':(367,'3e80fe43343e5662f1cd066e8e0183618008b45699320f68f16b83babd8b93f4'),
    'blockmap':(130140,'fe17782590661527f4ac3b8040f571e84289ef33addfe0f55669fe160ebc4649'),
    'footer':(4,'c6e24c7d84797e5fd43374ab8da560e00ef3231606af27c02f88ab15fb444177'),
}
if __name__=='__main__':
    try:
        for name,(size,dig) in inspect().items():
            ref=EXPECTED[name]
            result='matched' if (size,dig)==ref else ('length-differs' if size!=ref[0] else 'digest-differs')
            print('::notice title=AppImage '+name+'::'+result,flush=True)
    except (OSError,ValueError,struct.error,zlib.error,AttributeError) as err:
        labels={'not-regular','link-count','size-bound','type','elf','fs','fs-length','short-read','changed','footer-bound','padding','blockmap-bound','blockmap-shape'}
        label=str(err) if isinstance(err,ValueError) and str(err) in labels else 'unavailable-or-unsafe'
        print('::notice title=AppImage component inspection::'+label,flush=True)
        raise SystemExit(1)
