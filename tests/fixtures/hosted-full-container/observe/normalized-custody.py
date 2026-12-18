import hashlib,json,os,stat,sys
from pathlib import Path
base=Path(sys.argv[1]); image=Path(sys.argv[2]); inner=Path(sys.argv[3])
assert base.is_dir() and not base.is_symlink()
def fast_digest(f):
 h=hashlib.sha256()
 for chunk in iter(lambda:f.read(1048576),b""): h.update(chunk)
 return h.hexdigest()
def sha(p):
 with p.open('rb') as f: return fast_digest(f)
entries=[]
for p in sorted(base.rglob('*'),key=lambda p:os.fsencode(p.relative_to(base))):
 s=p.lstat(); name=p.relative_to(base).as_posix()
 assert '\n' not in name
 q={'path':name,'mode':stat.S_IMODE(s.st_mode)}
 if stat.S_ISLNK(s.st_mode): q.update(kind='link',target=os.readlink(p))
 elif stat.S_ISDIR(s.st_mode): q.update(kind='dir')
 elif stat.S_ISREG(s.st_mode): q.update(kind='file',size=s.st_size,sha256=sha(p))
 else: raise ValueError('unexpected entry type')
 entries.append(q)
assert len(entries)<=128
with image.open('rb') as f:
 header=hashlib.sha256(f.read(944632)).hexdigest()
 f.seek(944632+inner.stat().st_size); trailer=fast_digest(f)
print(json.dumps({'entry_count':len(entries),'entries':entries,'runtime':header,'squashfs':sha(inner),'blockmap':trailer,'image':sha(image)},sort_keys=True,separators=(',',':')))
