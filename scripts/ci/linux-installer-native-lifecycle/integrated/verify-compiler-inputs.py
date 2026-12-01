import hashlib,json,stat,sys
from pathlib import Path
root,pin=map(Path,sys.argv[1:])
expected=json.loads(pin.read_bytes()); observed={}
for p in sorted(root.rglob('*')):
    st=p.lstat()
    name=p.relative_to(root).as_posix()
    if stat.S_ISDIR(st.st_mode):continue
    if stat.S_ISLNK(st.st_mode):
        link=str(p.readlink()); assert p.resolve(strict=True).is_relative_to(root) and p.resolve().is_file()
        observed[name]={'target':link}
        continue
    assert stat.S_ISREG(st.st_mode) and not st.st_mode&0o7000 and st.st_size<=100*1024**2
    observed[name]={'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':st.st_size,'mode':stat.S_IMODE(st.st_mode)}
assert observed==expected,(len(observed),len(expected),sorted(k for k in set(observed)|set(expected) if observed.get(k)!=expected.get(k))[:8])
print('verified compiler inputs:',len(observed))
