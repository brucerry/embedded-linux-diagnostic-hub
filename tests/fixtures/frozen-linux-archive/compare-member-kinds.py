"""Bounded build comparison; emits no artifact and never admits installation."""
import gzip, hashlib, json, os, stat, sys, tarfile
from pathlib import Path
BASELINE_SHA='f148e9a21126e72d31b877571b5b559a84c0e28d91b9d701463fa4099c0d4abb'
def sig(s):return s.st_dev,s.st_ino,s.st_uid,s.st_mode,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns
def h(f):
    d=hashlib.sha256()
    for b in iter(lambda:f.read(2**20),b''):d.update(b)
    return d.hexdigest()
def changed_fields(want, got):
    if got is None:
        return ['missing']
    values=[]
    if want['type'] != got['type']:
        values.append('type')
    if want['mode'] != got['mode']:
        values.append('mode')
    if want['type']==got['type']=='file' and any(want[k]!=got[k] for k in ('bytes','sha256')):
        values.append('content')
    return sorted(values)
def observe(source,baseline):
    b=json.loads(baseline)
    expected=b['members']
    s=source.lstat()
    assert source.is_absolute() and source.resolve(strict=True)==source
    assert stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid() and not s.st_mode&0o7022
    assert 0<s.st_size<=200*2**20
    with os.fdopen(os.open(source,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as raw:
        assert sig(os.fstat(raw.fileno()))==sig(s)
        sha=h(raw);raw.seek(0)
        rows={};total=0
        with tarfile.open(fileobj=raw,mode='r|gz') as t:
            for m in t:
                assert m.name in expected and m.name not in rows and (m.isreg() or m.isdir())
                r={'type':'file' if m.isreg() else 'directory','mode':m.mode}
                if m.isreg():
                    assert 0<=m.size<=350*2**20
                    total+=m.size
                    assert total<=400*2**20
                    with t.extractfile(m) as f:r.update(bytes=m.size,sha256=h(f))
                rows[m.name]=r
        assert sig(os.fstat(raw.fileno()))==sig(s) and sig(source.lstat())==sig(s)
    mismatches=sorted(k for k,v in expected.items() if rows.get(k)!=v)
    kinds={k:changed_fields(expected[k],rows.get(k)) for k in mismatches}
    return {'archiveSha256':sha,'sameOuterBytes':sha==b['archiveSha256'],'samePayload':not mismatches,'differentMembers':mismatches,'installationAttempted':False,'differenceKinds':kinds}
if __name__=='__main__':
    assert len(sys.argv)==3
    baseline=Path(sys.argv[1]).read_bytes()
    assert len(baseline)<=65536 and hashlib.sha256(baseline).hexdigest()==BASELINE_SHA
    print(json.dumps(observe(Path(sys.argv[2]),baseline),separators=(',',':')))
