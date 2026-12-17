import hashlib,json,os,stat,sys,tarfile,pathlib,re
def require(b):
    if not b: raise ValueError('member admission refused')
def rowkey(row):
    return hashlib.sha256(json.dumps([row.name,row.type.decode(),row.size,row.mode,row.uid,row.gid,row.linkname],separators=(',',':')).encode()).hexdigest()
def settime(h,n):
    require(len(h)==512 and h[257:263]==b'ustar\0' and h[154:156]==b' \0')
    h[136:148]=format(n,'011o').encode()+b'\0' if n else bytes(12)
    h[148:156]=b'        '
    h[148:156]=format(sum(h),'06o').encode()+b' \0'
    return h
def index(f):
    with tarfile.open(fileobj=f,mode='r:') as t:
        found=[]
        for row in t:
            require(len(found)<82 and not row.pax_headers and row.offset_data-row.offset==512 and (row.isfile() or row.isdir()))
            found.append((row.offset,rowkey(row),int(row.mtime)))
    require(len(found)==82)
    return found
def run(p,manifest,expected):
    require(p.name=='1.tar' and p.resolve()==p and p.parent.stat().st_uid==os.getuid() and stat.S_IMODE(p.parent.stat().st_mode)==0o700)
    rows=manifest.read_bytes()
    require(len(rows)<10000 and hashlib.sha256(rows).hexdigest()==expected)
    sealed=[]
    for line in rows.splitlines():
        require(re.fullmatch(rb'[0-9]{1,9}\t[0-9a-f]{64}\t[0-9]{1,10}',line))
        off,key,ts=line.split(b'\t'); sealed.append((int(off),key.decode(),int(ts)))
    require(len(sealed)==82 and sorted(set(x[0] for x in sealed))==[x[0] for x in sealed])
    fd=os.open(p,os.O_RDWR|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,'r+b') as f:
        meta=os.fstat(f.fileno())
        require(stat.S_ISREG(meta.st_mode) and meta.st_nlink==1 and meta.st_uid==os.getuid() and meta.st_size==342796800)
        require([(off,key) for off,key,_ in index(f)]==[(off,key) for off,key,_ in sealed])
        for off,_,ts in sealed:
            f.seek(off); h=bytearray(f.read(512)); f.seek(off); require(f.write(settime(h,ts))==512)
        f.flush(); f.seek(0)
        digest=hashlib.sha256()
        for chunk in iter(lambda:f.read(1048576),b''):digest.update(chunk)
        return digest.hexdigest()
if __name__=='__main__':
    actual=run(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]),sys.argv[3])
    if actual!='ebf41c87a658be6fd569bcd0ae67faf45256656f77844764c7020f4e8368857b':
        sys.exit('fresh normalized raw tar mismatch')
    print('fresh normalized raw tar exact')
