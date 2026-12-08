import hashlib, json, os, stat, sys
from pathlib import Path
from accept_archive import ARCHIVE
prefix='Diagnostic-Hub-linux-x64'
def h(b):return hashlib.sha256(b).hexdigest()
def sealed(name,sha):
    raw=Path(__file__).with_name(name).read_bytes()
    if h(raw)!=sha: raise ValueError('input receipt mismatch: '+name)
    return json.loads(raw)
def pin_inventory(root):
    e=sealed('expected.json','f148e9a21126e72d31b877571b5b559a84c0e28d91b9d701463fa4099c0d4abb')
    j=sealed('metadata.json','07b340bb55bd317ed55788844b5664ed666b647a7e0f39d3696dcf512b6043b9')
    if e['archiveSha256']!=ARCHIVE: raise ValueError('inventory parent')
    members=e['members']; rows=j['metadata']
    if len(members)!=84 or len(rows)!=84 or {r['name'] for r in rows}!=members.keys(): raise ValueError('manifest cardinality')
    actual={str(f.relative_to(root)) for f in root.rglob('*')}
    expected={r.removeprefix(prefix+'/') for r in members if r!=prefix}
    if actual!=expected: raise ValueError('missing/extra members')
    items=[]
    for row in rows:
        name=row['name']; rel='.' if name==prefix else name.removeprefix(prefix+'/')
        if rel!='.' and (not name.startswith(prefix+'/') or '..' in Path(rel).parts): raise ValueError('member path')
        p=root/rel;s=p.lstat(); v=members[name]
        if stat.S_IMODE(s.st_mode)!=v['mode'] or s.st_uid!=os.getuid(): raise ValueError('mode/owner: '+rel)
        if v['type']=='directory':
            if not stat.S_ISDIR(s.st_mode): raise ValueError('directory: '+rel)
        else:
            if not stat.S_ISREG(s.st_mode) or s.st_nlink!=1 or s.st_size!=v['bytes']: raise ValueError('file: '+rel)
            with p.open('rb') as f:
                if hashlib.file_digest(f,'sha256').hexdigest()!=v['sha256']: raise ValueError('digest: '+rel)
        items.append((p,row['mtime']))
    return items
if __name__=='__main__':
    root=Path(sys.argv[1])
    if not root.is_absolute() or root.is_symlink() or not root.is_dir(): raise SystemExit('isolated unpacked tree required')
    items=pin_inventory(root)
    if sys.argv[2:]==['--apply-mtimes']:
        for p,t in reversed(items):os.utime(p,(t,t),follow_symlinks=False)
    elif sys.argv[2:]: raise SystemExit('unexpected arguments')
    print('Verified all 84 frozen archive members and modes.')
