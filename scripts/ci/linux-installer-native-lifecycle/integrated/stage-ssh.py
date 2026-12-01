"""Local source candidate preview; no dependencies executed or approved by this tool."""
import base64, hashlib, io, json, re, sys, tarfile
from pathlib import Path, PurePosixPath

pins, incoming, dest = map(Path, sys.argv[1:])
assert dest.is_dir() and not any(dest.iterdir())
names = ('@automattic/ssh2', 'asn1', 'bcrypt-pbkdf', 'safer-buffer', 'tweetnacl')
readback = {}
for name in names:
    key = 'node_modules/' + name
    pin = json.loads(pins.read_bytes())['dependencies'][key]
    f = incoming / (name.rsplit('/', 1)[-1] + '.tgz')
    with f.open('rb') as stream:
        raw = stream.read(2**20 + 1)
    assert 0 < len(raw) <= 2**20
    assert hashlib.sha256(raw).hexdigest() == pin['sha256'], name
    if 'sri' in pin:
        assert 'sha512-' + base64.b64encode(hashlib.sha512(raw).digest()).decode() == pin['sri']
    if 'bytes' in pin:
        assert len(raw) == pin['bytes']
    files = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode='r:gz') as tar:
        seen = set()
        for m in tar:
            path = PurePosixPath(m.name)
            assert path.parts and path.parts[0] == 'package' and '..' not in path.parts and '\\' not in m.name
            assert path not in seen and len(seen) < 512 and (m.isfile() or m.isdir()) and not m.mode & 0o7000
            seen.add(path)
            rel = PurePosixPath(*path.parts[1:])
            if not m.isfile():
                continue
            if name == '@automattic/ssh2' and rel.parts[0] not in ('lib', 'package.json', 'LICENSE'):
                continue
            assert rel.suffix not in ('.node', '.so', '.dll', '.dylib') and m.size <= 2**20
            data = tar.extractfile(m).read()
            assert len(data) == m.size and not data.startswith(b'\x7fELF')
            files[str(rel)] = data
    meta = json.loads(files['package.json'])
    assert meta['name'] == name and meta['version'] == pin['version']
    assert set(meta.get('dependencies', {})) <= set(names)
    if name != '@automattic/ssh2':
        assert not any(k in meta.get('scripts', {}) for k in ('preinstall','install','postinstall'))
    entry = PurePosixPath(meta.get('main','index.js')).as_posix()
    if entry not in files:
        assert entry+'.js' in files or entry.rstrip('/')+'/index.js' in files
    else:
        assert entry.endswith('.js')
    catalog = {}
    for rel, data in files.items():
        target = dest / key / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open('xb') as output:
            output.write(data)
        assert target.read_bytes() == data
        catalog[rel] = hashlib.sha256(data).hexdigest()
    license_files = [f for f in catalog if re.match('(?:LICENSE|COPYING)(?:$|[.])', f, re.I)]
    assert license_files, (name, list(catalog))
    readback[name] = {'files': len(files), 'archiveSHA256': pin['sha256'], 'version': pin['version'],
                      'dependencies': sorted(meta.get('dependencies',{})), 'licenseFiles': license_files}
assert not list(dest.rglob('*.node'))
assert not (dest/'node_modules/cpu-features').exists()
assert not (dest/'node_modules/@automattic/ssh2/install.js').exists()
print(json.dumps({'packages':readback,'packageScriptsExecuted':False,'releaseAdmission':False}, indent=2))
