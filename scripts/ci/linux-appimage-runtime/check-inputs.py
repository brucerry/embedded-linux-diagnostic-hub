"""Verify exact runtime build input bytes and patched recipe before execution."""
import hashlib, json, os, re, stat, sys
from pathlib import Path
here = Path(__file__).resolve().parent
manifest = json.loads((here/'runtime-pin.json').read_bytes())

def regular(path, expected):
    with os.fdopen(os.open(path, os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK), 'rb') as f:
        st = os.fstat(f.fileno())
        assert stat.S_ISREG(st.st_mode) and st.st_nlink == 1
        assert st.st_size == expected['bytes']
        sha = hashlib.sha256()
        for buf in iter(lambda:f.read(1<<20), b''):
            sha.update(buf)
        assert sha.hexdigest() == expected['sha256'], path.name

def main():
    inputs, recipe = [Path(s).resolve(strict=True) for s in sys.argv[1:3]]
    assert inputs.is_dir() and recipe.is_dir()
    for scope, pins in ((inputs, manifest['inputs']), (recipe, manifest['source'])):
        for rel, expected in pins.items():
            p = scope/rel
            assert p.resolve(strict=True) == p and p.is_relative_to(scope)
            regular(p, expected)
    for repo in ('main', 'community'):
        archive = inputs/'pins'/repo/'APKINDEX.tar.gz'
        assert archive.resolve(strict=True) == archive
        regular(archive, manifest['inputs'][f'pins/{repo}/x86_64/APKINDEX.tar.gz'])
    lock = json.loads((inputs/'offline-inputs-2/apk-byte-lock.json').read_bytes())
    assert lock['basedOnVerifiedSignedArchives'] is True and len(lock['packages']) == 97
    seen = set()
    for row in lock['packages']:
        repo, name = row['repo'], row['file']
        assert repo in ('main', 'community') and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.+\-]+\.apk', name)
        p = inputs/'pins'/repo/'x86_64'/name
        assert row['path'] == p.relative_to(inputs).as_posix()
        assert p not in seen and p.resolve(strict=True) == p
        regular(p, {'bytes':row['archiveBytes'], 'sha256':row['sha256']})
        seen.add(p)
    assert all(len(list((inputs/'pins'/repo/'x86_64').glob('*.apk'))) == sum(p.parent.parent.name == repo for p in seen) for repo in ('main', 'community'))
    print('verified 97 APKs, two signed index bytes and the exact runtime source recipe')

if __name__ == '__main__':
    main()
