"""Normalize modes only in the new, manifest-verified staging copy."""
import hashlib, json, os, stat, sys
from pathlib import Path
base=Path(sys.argv[1])
assert base.is_absolute() and base.resolve(strict=True)==base and base.is_dir()
assert base.stat().st_uid==os.getuid() and stat.S_IMODE(base.stat().st_mode)==0o700
assert base.name.startswith(('hub-fuse-image.', 'hub-mode-preflight.'))
root=base/'Diagnostic-Hub-linux-x64'
assert root.resolve(strict=True)==root
raw=Path(__file__).with_name('manifest.json').read_bytes()
assert hashlib.sha256(raw).hexdigest()=='82238739c037e72a3acee51c4d0123d96d0859b755515e16e1062eb9cdd63e08'
data=json.loads(raw)
assert data['source']=='d883ccc7af6c95bd2510eda1b1bbe9ab91bee330'
rows=data['rows']; assert len(rows)==87
assert {str(f.relative_to(root)) for f in [root,*root.rglob('*')]}=={r['path'] for r in rows}
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
    return h.hexdigest()
before=[]
for row in rows:
    p=root/row['path']; s=p.lstat()
    assert p.resolve(strict=True)==p and s.st_uid==os.getuid() and not row['mode'] & 0o7000
    if row['kind']=='file':
        assert stat.S_ISREG(s.st_mode) and s.st_nlink==1
        assert (s.st_size,digest(p))==(row['bytes'],row['sha256']), 'staged content differs: '+row['path']
    else:
        assert row['kind']=='directory' and stat.S_ISDIR(s.st_mode)
    before.append((p,row['mode']))
# Validate all content and identities before making any staging permission changes.
for p,mode in before:
    os.chmod(p,mode,follow_symlinks=False)
assert all(stat.S_IMODE(p.lstat().st_mode)==mode for p,mode in before)
print('Retained staging inventory and modes match (87 entries).')
