"""Verify archive bytes before extracting inert compiler inputs. Never run dependency scripts."""
import base64, concurrent.futures, hashlib, io, json, re, sys, tarfile
from pathlib import Path, PurePosixPath
from urllib.request import build_opener, HTTPRedirectHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError('unexpected npm redirect')

pin, inventory, out=map(Path,sys.argv[1:4])
expected=sys.argv[4]
cache=Path(sys.argv[5]) if len(sys.argv)==6 else None
sha=lambda b:hashlib.sha256(b).hexdigest()
pinraw=pin.read_bytes()
assert re.fullmatch(r'[a-f0-9]{64}',expected) and sha(pinraw)==expected
rows=json.loads(pinraw)['dependencies']
assert len(rows)==59 and not any(out.iterdir())
invraw=inventory.read_bytes()
assert sha(invraw)=='10ca8c82400051f161fc9316bbfa029a545a2ff0035b42467507cd0c050fed5a'
inv=json.loads(invraw)
archives=out/'archives'; archives.mkdir()
ssh=out/'ssh-archives'; ssh.mkdir()
def take(pair):
    i,(key,row)=pair
    name=row['name']; ver=row['version']
    assert re.fullmatch(r'(?:@[a-z0-9_.-]+/)?[a-zA-Z0-9_.-]+',name)
    assert re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.+-]{0,60}',ver)
    assert key.startswith('node_modules/') and key.endswith('/'+name)
    assert name not in {'ssh2','esbuild','electron-builder','app-builder-lib','cpu-features'} and not name.startswith('@esbuild/')
    url=f"https://registry.npmjs.org/{name}/-/{name.rsplit('/',1)[-1]}-{ver}.tgz"
    assert row['officialRegistryURL']==url
    if cache:
        with (cache/f'{i}.tgz').open('rb') as archived:
            raw=archived.read(32*1024**2+1)
    else:
        with build_opener(NoRedirect()).open(url,timeout=25) as request:
            assert request.url==url
            raw=request.read(32*1024**2+1)
    assert 0<len(raw)<=32*1024**2 and sha(raw)==row['sha256'],name
    assert 'sha512-'+base64.b64encode(hashlib.sha512(raw).digest()).decode()==row['sri'],name
    p=archives/f'{i}.tgz'; p.write_bytes(raw)
    return i,key,row,p

with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
    verified=list(pool.map(take,enumerate(sorted(rows.items()))))
for i,key,row,archive in verified:
    name=row['name']; seen=set()
    root={9:'node v24.19',10:'react',11:'react-dom',12:'semver',13:'ssh2',14:'node v18.19'}.get(i,'package')
    with tarfile.open(archive,mode='r:gz') as tar:
        for item in tar:
            p=PurePosixPath(item.name)
            assert len(p.parts)>=1 and p.parts[0]==root and '..' not in p.parts and '\\' not in item.name
            assert p not in seen and len(seen)<12000 and (item.isfile() or item.isdir()) and not item.mode&0o7000
            seen.add(p)
            if item.isdir():continue
            rel=PurePosixPath(key,*p.parts[1:])
            assert not rel.is_absolute()
            path=rel.relative_to('node_modules').as_posix(); record=inv[path]
            assert item.size==record['bytes']
            raw=tar.extractfile(item).read()
            assert sha(raw)==record['sha256'],path
            dest=out/rel; dest.parent.mkdir(parents=True,exist_ok=True)
            with dest.open('xb') as f:f.write(raw)
            dest.chmod(record['mode'])
    if name in ('@automattic/ssh2','asn1','bcrypt-pbkdf','safer-buffer','tweetnacl'):
        (ssh/(name.rsplit('/',1)[-1]+'.tgz')).write_bytes(archive.read_bytes())
node_modules=out/'node_modules'
for path,row in inv.items():
    if 'target' not in row:continue
    assert path in ('.bin/vite','.bin/tsc')
    dest=node_modules/path; dest.parent.mkdir(exist_ok=True)
    target=(dest.parent/row['target']).resolve(strict=True)
    assert target.is_relative_to(node_modules.resolve()) and target.is_file()
    dest.symlink_to(row['target'])
print('Verified 59 archive hashes and recreated exact input files. No dependency scripts ran.')
